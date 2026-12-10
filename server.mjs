import http from 'node:http';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openStore, Problem, need } from './lib/store.mjs';

const files={
  '/':['index.html','text/html; charset=utf-8'],
  '/app.js':['app.js','text/javascript; charset=utf-8'],
  '/style.css':['style.css','text/css; charset=utf-8'],
  '/manifest.webmanifest':['manifest.webmanifest','application/manifest+json'],
  '/icon.svg':['icon.svg','image/svg+xml'],
  '/sw.js':['sw.js','text/javascript; charset=utf-8']
};
async function body(req){
  need(req.headers['content-type']?.split(';')[0]==='application/json','JSON required',415);
  need(!['cross-site'].includes(req.headers['sec-fetch-site']),'Cross-site request rejected',403);
  let size=0;const chunks=[];
  for await(const c of req){size+=c.length;if(size>16384)throw new Problem('Request too large',413);chunks.push(c)}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{throw new Problem('Invalid JSON')}
}
export function createApp({path=process.env.FQ_DB||'data/familyquest.sqlite',zone=process.env.FQ_TZ||'Africa/Johannesburg',secureCookie=process.env.FQ_SECURE_COOKIE==='1'}={}){
  const store=openStore(path,zone),attempts=new Map();
  const snapshot=process.env.FQ_GATEWAY_SNAPSHOT;
  const report=process.env.FQ_GATEWAY_REPORT;
  function publish(){
    if(!snapshot)return;
    try{writeFileSync(snapshot+'.tmp',JSON.stringify(store.gatewaySnapshot()),{mode:0o600});renameSync(snapshot+'.tmp',snapshot)}catch(e){console.error('Gateway snapshot unavailable:',e.code||e.name)}
  }
  function gateway(){
    if(!report)return {mode:'simulation',devices:[]};
    try{const r=JSON.parse(readFileSync(report,'utf8'));if(Date.now()-r.generated>15000||r.generated>Date.now())return {mode:'unknown',devices:[]};return r}catch{return {mode:'unknown',devices:[]}}
  }
  publish();
  const ticker=snapshot?setInterval(publish,3000):null;ticker?.unref();

  const cookie=(value,maxAge)=>'fq_session='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+maxAge+(secureCookie?'; Secure':'');
  const server=http.createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value))};
    const token=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('fq_session='))?.slice(11);
    try{
      const url=new URL(req.url,'http://local');
      if(req.method==='GET'&&Object.hasOwn(files,url.pathname)){
        const [file,type]=files[url.pathname];res.writeHead(200,{'Content-Type':type});return res.end(readFileSync(new URL('./public/'+file,import.meta.url)));
      }
      if(req.method==='GET'&&url.pathname==='/health')return send(200,{ok:true,mode:gateway().mode});
      if(req.method==='POST'&&url.pathname==='/api/login'){
        const b=await body(req),key=req.socket.remoteAddress||'local',time=Date.now();
        for(const [k,v] of attempts)if(v.until<=time)attempts.delete(k);
        const attempt=attempts.get(key)||{count:0,until:time+5*60000};
        need(attempt.count<10,'Too many login attempts; try again in five minutes',429);
        attempt.count++;attempts.set(key,attempt);
        const session=store.login(b?.username,b?.password);attempts.delete(key);
        res.setHeader('Set-Cookie',cookie(session,604800));return send(200,{ok:true});
      }
      if(req.method==='POST'&&url.pathname==='/api/logout'){
        await body(req);store.logout(token);res.setHeader('Set-Cookie',cookie('',0));return send(200,{ok:true});
      }
      const actor=store.authenticate(token);
      need(actor,'Sign in required',401);
      if(req.method==='GET'&&url.pathname==='/api/state'){const g=gateway();return send(200,{...store.state(actor),mode:g.mode,gateway:actor.role==='parent'?g:undefined});}
      if(req.method==='POST'&&url.pathname.startsWith('/api/')){
        const b=await body(req);
        const current=store.authenticate(token);need(current,'Sign in required',401);
        const result=store.action(current,url.pathname.slice(5),b);publish();return send(200,result);
      }
      return send(404,{error:'Not found'});
    }catch(e){
      if(e instanceof Problem)return send(e.status,{error:e.message});
      if(String(e.code||'').startsWith('ERR_SQLITE')&&/UNIQUE constraint/.test(e.message))return send(409,{error:'An entry already exists'});
      console.error('Request failed:',e.code||e.name);return send(500,{error:'Request failed'});
    }
  });
  server.requestTimeout=15000;server.headersTimeout=10000;
  server.once('close',()=>{if(ticker)clearInterval(ticker)});
  return {server,store};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const path=process.env.FQ_DB||'data/familyquest.sqlite',zone=process.env.FQ_TZ||'Africa/Johannesburg';
  if(process.argv[2]==='bootstrap'||process.argv[2]==='backup'){
    const store=openStore(path,zone);
    try{
      if(process.argv[2]==='bootstrap'){store.bootstrap(process.argv[4]||'Parent',process.argv[3],process.env.FQ_ADMIN_PASSWORD);console.log('Parent account created')}
      else{need(process.argv[3],'Provide a new backup destination');store.backup(resolve(process.argv[3]));console.log('Backup created')}
    }finally{store.close()}
  }else{
    const {server,store}=createApp({path,zone});
    server.listen(Number(process.env.PORT||8080),process.env.HOST||'127.0.0.1',()=>console.log('FamilyQuest (simulation mode) listening'));
    for(const sig of ['SIGTERM','SIGINT'])process.once(sig,()=>server.close(()=>{store.close();process.exit(0)}));
  }
}
