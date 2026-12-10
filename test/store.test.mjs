import test from 'node:test';
import assert from 'node:assert/strict';
import { openStore, calendar } from '../lib/store.mjs';
import { createApp } from '../server.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const pw='testing-password-2026';
function fixture(t){
 const s=openStore(':memory:','UTC');t.after(()=>s.close());
 const p=s.bootstrap('Parent','parent',pw),parent=s.authenticate(s.login('parent',pw));
 const c=s.action(parent,'members',{name:'Child',username:'child',password:pw,role:'child'}).id;
 const child=s.authenticate(s.login('child',pw));
 return {s,p,c,parent,child};
}
test('calendar follows local day and Monday week',()=>{
 assert.deepEqual(calendar(Date.parse('2026-12-06T23:30:00Z'),'Africa/Johannesburg'),{day:'2026-12-07',week:'2026-12-07',month:'2026-12',minute:90});
});
test('bootstrap once, login, password reset revokes sessions',t=>{
 const {s,c,parent}=fixture(t);assert.throws(()=>s.bootstrap('Again','again',pw));assert.throws(()=>s.login('child','wrong'));
 const token=s.login('child',pw);s.action(parent,'credentials',{id:c,username:'child',password:'replacement-password'});assert.equal(s.authenticate(token),null);assert.throws(()=>s.login('child',pw));assert.ok(s.login('child','replacement-password'));
});
test('child cannot create or approve chores; approval credits exactly once',t=>{
 const {s,c,parent,child}=fixture(t);
 const data={member:c,title:'Dishes',xp:20,minutes:30,frequency:'once'};
 assert.throws(()=>s.action(child,'chores',data),/Parent/);
 const id=s.action(parent,'chores',data).id;
 s.action(child,'transition',{id,action:'submit'});
 assert.throws(()=>s.action(child,'transition',{id,action:'approve'}),/Parent/);
 s.action(parent,'transition',{id,action:'approve'});
 assert.throws(()=>s.action(parent,'transition',{id,action:'approve'}));
 assert.equal(s.state(child).wallet.minutes,30);assert.equal(s.state(child).wallet.xp,20);
 assert.equal(s.state(child).accounts.length,0);
});
test('recurrence idempotent and child cannot submit another member chore',t=>{
 const {s,p,c,parent,child}=fixture(t);
 s.action(parent,'chores',{member:c,title:'Daily',xp:10,minutes:15,frequency:'day'});
 assert.equal(s.state(child).chores.length,1);assert.equal(s.state(child).chores.length,1);
 const id=s.action(parent,'chores',{member:p,title:'Private',xp:10,minutes:15,frequency:'once'}).id;
 assert.throws(()=>s.action(child,'transition',{id,action:'submit'}),/Not your chore/);
});
test('credit spending, duplicate sessions, and cancellation refund',t=>{
 const {s,c,parent,child}=fixture(t);
 s.action(parent,'adjust',{member:c,minutes:100});
 s.action(parent,'settings',{dailyCap:100,startMinute:0,endMinute:1440});
 const device=s.action(parent,'devices',{name:'Xbox',owner:'',kind:'xbox'}).id;
 // Use a zone-independent time stub to avoid testing near midnight.
 const original=Date.now;Date.now=()=>Date.parse('2026-12-10T12:00:00Z');
 try{
 const session=s.action(child,'start-session',{device,minutes:30}).id;
 assert.equal(s.state(child).wallet.minutes,70);
 assert.throws(()=>s.action(child,'start-session',{device,minutes:10}));
 s.action(child,'stop-session',{id:session});
 const reward=s.action(parent,'rewards',{title:'Movie',cost:20}).id;
 const redemption=s.action(child,'redeem',{id:reward}).id;
 assert.equal(s.state(child).wallet.minutes,50);
 s.action(parent,'fulfill',{id:redemption,status:'cancelled'});
 assert.equal(s.state(child).wallet.minutes,70);
 assert.throws(()=>s.action(parent,'fulfill',{id:redemption,status:'cancelled'}));
 }finally{Date.now=original}
});
test('legacy database migrates without losing approved rewards or duplicating credits',t=>{
 const dir=mkdtempSync(join(tmpdir(),'fq-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const path=join(dir,'db.sqlite');
 const old=new DatabaseSync(path);old.exec("CREATE TABLE members(id TEXT PRIMARY KEY,name TEXT NOT NULL); CREATE TABLE chores(id TEXT PRIMARY KEY,member TEXT NOT NULL REFERENCES members(id),title TEXT NOT NULL,xp INTEGER NOT NULL,minutes INTEGER NOT NULL,status TEXT NOT NULL); INSERT INTO members VALUES ('old','Legacy'); INSERT INTO chores VALUES ('chore','old','Old chore',12,25,'approved');");old.close();
 let s=openStore(path);s.bootstrap('Parent','parent',pw);let parent=s.authenticate(s.login('parent',pw));s.action(parent,'credentials',{id:'old',username:'legacy',password:pw});assert.equal(s.state(s.authenticate(s.login('legacy',pw))).wallet.minutes,25);s.close();
 s=openStore(path);assert.equal(s.state(s.authenticate(s.login('legacy',pw))).wallet.minutes,25);s.close();
});
test('HTTP authentication, cookie flags and cross-site write rejection',async t=>{
 const {server,store}=createApp({path:':memory:'});store.bootstrap('Parent','parent',pw);
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{await new Promise(r=>server.close(r));store.close()});
 const base='http://127.0.0.1:'+server.address().port;
 assert.equal((await fetch(base+'/api/state')).status,401);
 const res=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'parent',password:pw})});assert.equal(res.status,200);
 const cookie=res.headers.get('set-cookie');assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Strict/);
 const headers={cookie:cookie.split(';')[0],'Content-Type':'application/json'};
 assert.equal((await fetch(base+'/api/state',{headers})).status,200);
 assert.equal((await fetch(base+'/api/members',{method:'POST',headers:{...headers,'Sec-Fetch-Site':'cross-site'},body:'{}'})).status,403);
});

test('device binding is parent-only and immutable; disabled devices remain in snapshot',t=>{
 const {s,c,parent,child}=fixture(t);
 const device=s.action(parent,'devices',{name:'Xbox',owner:c,kind:'xbox'}).id;
 assert.throws(()=>s.action(child,'device-binding',{id:device,mac:'02:00:00:00:00:01'}),/Parent/);
 s.action(parent,'device-binding',{id:device,mac:'02:00:00:00:00:01'});
 assert.throws(()=>s.action(parent,'device-binding',{id:device,mac:'02:00:00:00:00:02'}),/cannot be replaced/);
 assert.deepEqual(s.gatewaySnapshot().devices,[{mac:'02:00:00:00:00:01',enabled:true,until:null}]);
 s.action(parent,'device-status',{id:device,enabled:0});
 assert.deepEqual(s.gatewaySnapshot().devices,[{mac:'02:00:00:00:00:01',enabled:false,until:null}]);
});
