import {createHash,createHmac,timingSafeEqual,randomBytes,scrypt as scryptCallback} from 'node:crypto';
import {promisify} from 'node:util';
import {get,head,put,BlobNotFoundError} from '@vercel/blob';

const scrypt=promisify(scryptCallback);
const accountPath='account-owner-v1.json';
export const safeEqual=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function keyAuthorized(value) {
  return typeof value==='string'&&/^[\w-]{43}$/.test(value)&&safeEqual(createHash('sha256').update(value).digest('hex'),process.env.PICOTANDOO_KEY_HASH);
}
export async function readPrivate(path) {
  try {
    const meta=await head(path);
    const response=await get(meta.url,{access:'private',useCache:false});
    if(!response||response.statusCode!==200)throw Error('Storage unavailable');
    return {value:await new Response(response.stream).json(),etag:meta.etag};
  } catch(error) {
    if(error instanceof BlobNotFoundError)return null;
    throw error;
  }
}
export async function account() {return (await readPrivate(accountPath))?.value;}
export async function createAccount(email,password) {
  const salt=randomBytes(24).toString('hex');
  const hash=(await scrypt(password,salt,64)).toString('hex');
  const owner={email,salt,hash,version:randomBytes(24).toString('hex')};
  await put(accountPath,JSON.stringify(owner),{access:'private',addRandomSuffix:false,contentType:'application/json'});
  return owner;
}
export async function verifyPassword(password,owner) {
  const computed=(await scrypt(password,owner.salt,64)).toString('hex');
  return safeEqual(computed,owner.hash);
}
const cookieName='__Host-picotandoo';
const sign=value=>createHmac('sha256',process.env.PICOTANDOO_KEY_HASH).update(value).digest('base64url');
export function setSession(res,owner) {
  const payload=Buffer.from(JSON.stringify({version:owner.version,expires:Date.now()+7*86400000})).toString('base64url');
  res.setHeader('Set-Cookie',cookieName+'='+payload+'.'+sign(payload)+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=604800');
}
export function clearSession(res) {
  res.setHeader('Set-Cookie',cookieName+'=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0');
}
export async function session(req) {
  try {
    const raw=String(req.headers.cookie??'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1);
    if(!raw||raw.length>1000)return null;
    const [payload,signature]=raw.split('.');
    if(!safeEqual(sign(payload),signature))return null;
    const data=JSON.parse(Buffer.from(payload,'base64url').toString());
    if(!Number.isFinite(data.expires)||data.expires<Date.now())return null;
    const owner=await account();
    return owner&&safeEqual(data.version,owner.version)?owner:null;
  }catch{return null;}
}
export function sameOrigin(req) {
  const origin=req.headers.origin;
  const host=req.headers.host;
  return typeof origin==='string'&&origin==='https://'+host;
}
export async function consumeAttempt(req) {
  const ip=String(req.headers['x-vercel-forwarded-for']??req.headers['x-forwarded-for']??'unknown').split(',')[0].trim();
  const id=createHash('sha256').update(ip).digest('hex');
  const path='auth-attempts/'+id+'.json';
  for(let i=0;i<3;i++){
    const previous=await readPrivate(path);
    const now=Date.now();
    const state=previous?.value;
    const fresh=!state||now-state.started>15*60000;
    if(!fresh&&state.count>=8)return false;
    const next={started:fresh?now:state.started,count:fresh?1:state.count+1};
    try {
      await put(path,JSON.stringify(next),{access:'private',addRandomSuffix:false,allowOverwrite:Boolean(previous),
        ...(previous?{ifMatch:previous.etag}:{})});
      return true;
    } catch(error) {
      if(i===2)throw error;
    }
  }
  return false;
}
