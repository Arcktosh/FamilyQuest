import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
mkdirSync('data',{recursive:true});
const db=new DatabaseSync('data/familyquest.sqlite');
db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS members(id TEXT PRIMARY KEY,name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chores(id TEXT PRIMARY KEY,member TEXT NOT NULL REFERENCES members(id),title TEXT NOT NULL,xp INTEGER NOT NULL CHECK(xp>=0),minutes INTEGER NOT NULL CHECK(minutes>=0),status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','pending','approved')));
`);
const page=readFileSync(new URL('./public/index.html',import.meta.url));
const state=()=>({members:db.prepare("SELECT m.*,COALESCE(SUM(CASE WHEN c.status='approved' THEN c.xp ELSE 0 END),0) xp,COALESCE(SUM(CASE WHEN c.status='approved' THEN c.minutes ELSE 0 END),0) minutes FROM members m LEFT JOIN chores c ON c.member=m.id GROUP BY m.id ORDER BY xp DESC,m.name").all(),chores:db.prepare('SELECT * FROM chores ORDER BY rowid DESC').all()});
function label(v){if(typeof v!=='string'||!v.trim()||v.length>100)throw Error('Enter a name or title of 1–100 characters');return v.trim()}
function amount(v){if(!Number.isInteger(v)||v<0||v>1000)throw Error('Rewards must be integers between 0 and 1000');return v}
async function body(req){let raw='';for await(const c of req){raw+=c;if(raw.length>8192)throw Error('Request too large')}return JSON.parse(raw)}
const server=http.createServer(async(req,res)=>{
res.setHeader('X-Content-Type-Options','nosniff');
res.setHeader('Cache-Control','no-store');
res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'");
const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value))};
try{
if(req.method==='GET'&&req.url==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(page)}
if(req.method==='GET'&&req.url==='/api/state')return send(200,state());
if(req.method!=='POST'||!['/api/members','/api/chores','/api/transition'].includes(req.url))return send(404,{error:'Not found'});
if(req.headers['content-type']!=='application/json')return send(415,{error:'JSON required'});
const b=await body(req);
if(req.url==='/api/members')db.prepare('INSERT INTO members VALUES (?,?)').run(randomUUID(),label(b.name));
if(req.url==='/api/chores')db.prepare('INSERT INTO chores(id,member,title,xp,minutes) VALUES (?,?,?,?,?)').run(randomUUID(),b.member,label(b.title),amount(b.xp),amount(b.minutes));
if(req.url==='/api/transition'){
const transitions={submit:['open','pending'],approve:['pending','approved'],reject:['pending','open']};
const pair=Object.hasOwn(transitions,b.action)?transitions[b.action]:null;
if(!pair)throw Error('Unknown action');
const result=db.prepare('UPDATE chores SET status=? WHERE id=? AND status=?').run(pair[1],b.id,pair[0]);
if(!result.changes)return send(409,{error:'Invalid or already applied transition'});
}
return send(200,state());
}catch(e){return send(400,{error:'Request rejected: '+e.message})}
});
server.listen(Number(process.env.PORT||8080),process.env.HOST||'127.0.0.1',()=>console.log('FamilyQuest listening'));
