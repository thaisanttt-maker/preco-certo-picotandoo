import {account,clearSession,consumeAttempt,createAccount,keyAuthorized,sameOrigin,session,setSession,verifyPassword} from '../lib/auth.js';

export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  if(req.method==='GET'){
    const owner=await session(req);
    return res.json({authenticated:Boolean(owner),email:owner?.email,setup:!(await account())});
  }
  if(req.method!=='POST')return res.status(405).end();
  if(!sameOrigin(req))return res.status(403).end();
  const {action,email,password,key}=req.body??{};
  if(action==='logout'){clearSession(res);return res.json({ok:true});}
  if(!['login','setup'].includes(action))return res.status(400).json({error:'Solicitação inválida.'});
  if(!await consumeAttempt(req))return res.status(429).json({error:'Muitas tentativas. Aguarde 15 minutos e tente novamente.'});
  const normalized=typeof email==='string'?email.trim().toLowerCase():'';
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)||normalized.length>254||typeof password!=='string'||password.length>128){
    return res.status(400).json({error:'Confira o e-mail e a senha.'});
  }
  let owner=await account();
  if(action==='setup'){
    if(owner)return res.status(409).json({error:'O acesso já foi criado. Entre com seu e-mail e senha.'});
    if(!keyAuthorized(key))return res.status(401).json({error:'A chave de acesso está incorreta.'});
    if(password.length<12)return res.status(400).json({error:'Crie uma senha com pelo menos 12 caracteres.'});
    try {owner=await createAccount(normalized,password);}
    catch{return res.status(409).json({error:'Não foi possível criar o acesso. Atualize a página e confira se ele já foi criado.'});}
  } else {
    if(!owner)return res.status(401).json({error:'Primeiro, crie seu acesso usando sua chave.'});
    const valid=await verifyPassword(password,owner);
    if(!valid||normalized!==owner.email)return res.status(401).json({error:'E-mail ou senha incorretos.'});
  }
  setSession(res,owner);
  return res.json({ok:true});
}
