import {randomUUID} from 'node:crypto';
import {get,put,BlobNotFoundError} from '@vercel/blob';
import {session,sameOrigin} from '../lib/auth.js';

export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  if (!['GET','POST'].includes(req.method)) return res.status(405).end();
  if (req.method==='POST' && !sameOrigin(req) || !await session(req)) return res.status(401).end();
  if (req.method==='GET') {
    const id=req.query?.id;
    if (typeof id!=='string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)) return res.status(400).end();
    try {
      const photo=await get('order-photos/'+id+'.jpg',{access:'private',useCache:false});
      if (!photo || photo.statusCode!==200) return res.status(404).end();
      res.setHeader('Content-Type','image/jpeg');
      return res.end(Buffer.from(await new Response(photo.stream).arrayBuffer()));
    } catch(error) {
      if (error instanceof BlobNotFoundError) return res.status(404).end();
      return res.status(503).end();
    }
  }
  const {name,data}=req.body??{};
  if (typeof name!=='string' || !name.trim() || name.length>100 || typeof data!=='string' ||
      data.length>2_800_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return res.status(400).end();
  const bytes=Buffer.from(data,'base64');
  if (bytes.length<4 || bytes[0]!==255 || bytes[1]!==216 || bytes[2]!==255 ||
      bytes.at(-2)!==255 || bytes.at(-1)!==217) return res.status(400).end();
  const id=randomUUID();
  try {
    await put('order-photos/'+id+'.jpg',bytes,{access:'private',contentType:'image/jpeg',addRandomSuffix:false});
    return res.status(201).json({id,name:name.trim()});
  } catch {return res.status(503).end();}
}
