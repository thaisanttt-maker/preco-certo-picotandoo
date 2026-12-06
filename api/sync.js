import {createHash, timingSafeEqual} from 'node:crypto';
import {get, head, put, BlobNotFoundError, BlobPreconditionFailedError} from '@vercel/blob';
import {mergeData, validData} from '../public/data.js';

const filename = 'preco-certo-workspace-v1.json';
const limit = 900_000;
const digest = key => createHash('sha256').update(key).digest();

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const {PICOTANDOO_KEY_HASH: hash, BLOB_READ_WRITE_TOKEN: token} = process.env;
  const available = /^[a-f0-9]{64}$/.test(hash ?? '') && Boolean(token);
  if (req.method === 'HEAD') return res.status(available ? 204 : 503).end();
  if (req.method !== 'POST') return res.status(405).end();
  if (!available) return res.status(503).end();
  const authorization = String(req.headers.authorization ?? '');
  if (!/^Bearer [\w-]{43}$/.test(authorization) ||
      !timingSafeEqual(digest(authorization.slice(7)), Buffer.from(hash,'hex'))) return res.status(401).end();
  const input = req.body;
  if (!validData(input) || Buffer.byteLength(JSON.stringify(input)) > limit) return res.status(400).end();

  for (let attempt = 0; attempt < 3; attempt++) {
    let metadata;
    try {
      metadata = await head(filename);
    } catch (error) {
      if (!(error instanceof BlobNotFoundError)) throw error;
    }
    const current = metadata ? await get(metadata.url, {access:'private', useCache:false}) : null;
    if (metadata && (!current || current.statusCode !== 200 || !metadata.etag)) {
      return res.status(503).end();
    }
    const previous = current ? await new Response(current.stream).json() : {version:1,templates:[],history:[]};
    const merged = mergeData(previous, input);
    const content = JSON.stringify(merged);
    if (Buffer.byteLength(content) > limit) return res.status(413).end();
    if (!current && Object.values(merged).every(value => !Array.isArray(value) || value.length === 0)) return res.json(merged);
    if (current && content === JSON.stringify(previous)) return res.json(merged);
    try {
      await put(filename, content, {
        access:'private', contentType:'application/json', addRandomSuffix:false,
        allowOverwrite:Boolean(current), ...(current ? {ifMatch:metadata.etag} : {})
      });
      return res.json(merged);
    } catch (error) {
      const initialWriteRace = !current && /already exists/i.test(error.message);
      if (!(error instanceof BlobPreconditionFailedError) && !initialWriteRace) throw error;
    }
  }
  return res.status(409).end();
}
