import { DatabaseSync } from 'node:sqlite';
import { randomUUID, randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export class Problem extends Error {
  constructor(message, status=400){super(message);this.status=status}
}
export const need=(ok,msg,status=400)=>{if(!ok)throw new Problem(msg,status)};
export const text=(v,max=100)=>{need(typeof v==='string'&&v.trim()&&v.trim().length<=max,'Invalid text');return v.trim()};
export const integer=(v,min,max)=>{need(Number.isSafeInteger(v)&&v>=min&&v<=max,'Invalid number');return v};
const loginName=v=>{const s=text(v,40).toLowerCase();need(/^[a-z0-9_.-]{3,40}$/.test(s),'Username must be 3–40 letters, numbers, dots, dashes or underscores');return s};
const secret=v=>{need(typeof v==='string'&&v.length>=10&&v.length<=128,'Password must be 10–128 characters');return v};
const hash=v=>createHash('sha256').update(v).digest('hex');
const passwordHash=v=>{const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(secret(v),salt,64).toString('hex')};
const dummy=passwordHash('not-a-real-password');
const verify=(v,h)=>{if(typeof v!=='string'||v.length>128)return false;const [salt,key]=(h||dummy).split(':');return timingSafeEqual(scryptSync(v,salt,64),Buffer.from(key,'hex'))&&!!h};
const now=()=>Date.now();
const id=()=>randomUUID();
const DAY=86400000;
const isoDay=n=>new Date(n).toISOString().slice(0,10);
export function calendar(time,zone){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(time).map(p=>[p.type,p.value]));
  const day=parts.year+'-'+parts.month+'-'+parts.day;
  const utc=Date.parse(day+'T00:00:00Z'), weekday=new Date(utc).getUTCDay();
  return {day,week:isoDay(utc-((weekday+6)%7)*DAY),month:day.slice(0,7),minute:Number(parts.hour)*60+Number(parts.minute)};
}

export function openStore(path,zone='Africa/Johannesburg'){
  calendar(now(),zone);
  if(path!==':memory:')mkdirSync(dirname(path),{recursive:true,mode:0o700});
  const db=new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
  const run=(sql,...args)=>db.prepare(sql).run(...args);
  const get=(sql,...args)=>db.prepare(sql).get(...args);
  const all=(sql,...args)=>db.prepare(sql).all(...args);
  const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v}catch(e){db.exec('ROLLBACK');throw e}};
  tx(()=>{
    db.exec("CREATE TABLE IF NOT EXISTS members(id TEXT PRIMARY KEY,name TEXT NOT NULL); CREATE TABLE IF NOT EXISTS chores(id TEXT PRIMARY KEY,member TEXT NOT NULL REFERENCES members(id),title TEXT NOT NULL,xp INTEGER NOT NULL CHECK(xp>=0),minutes INTEGER NOT NULL CHECK(minutes>=0),status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','pending','approved')));");
    const add=(table,column,definition)=>{if(!all('PRAGMA table_info('+table+')').some(c=>c.name===column))db.exec('ALTER TABLE '+table+' ADD COLUMN '+column+' '+definition)};
    add('members','username','TEXT');add('members','password','TEXT');add('members','role',"TEXT NOT NULL DEFAULT 'child'");add('members','enabled','INTEGER NOT NULL DEFAULT 1');
    add('chores','template','TEXT');add('chores','period','TEXT');add('chores','approved_at','INTEGER');add('chores','note',"TEXT NOT NULL DEFAULT ''");
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS member_username ON members(username); CREATE UNIQUE INDEX IF NOT EXISTS chore_occurrence ON chores(template,period);");
    db.exec("CREATE TABLE IF NOT EXISTS templates(id TEXT PRIMARY KEY,member TEXT NOT NULL REFERENCES members(id),title TEXT NOT NULL,xp INTEGER NOT NULL,minutes INTEGER NOT NULL,frequency TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1); CREATE TABLE IF NOT EXISTS ledger(id TEXT PRIMARY KEY,member TEXT NOT NULL REFERENCES members(id),xp INTEGER NOT NULL,minutes INTEGER NOT NULL,kind TEXT NOT NULL,reference TEXT NOT NULL UNIQUE,created INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS auth_sessions(token TEXT PRIMARY KEY,member TEXT NOT NULL REFERENCES members(id),expires INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY,name TEXT NOT NULL,owner TEXT REFERENCES members(id),kind TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1); CREATE TABLE IF NOT EXISTS device_sessions(id TEXT PRIMARY KEY,device TEXT NOT NULL REFERENCES devices(id),member TEXT NOT NULL REFERENCES members(id),started INTEGER NOT NULL,ends INTEGER NOT NULL,status TEXT NOT NULL); CREATE UNIQUE INDEX IF NOT EXISTS active_device ON device_sessions(device) WHERE status='active'; CREATE UNIQUE INDEX IF NOT EXISTS active_member ON device_sessions(member) WHERE status='active'; CREATE TABLE IF NOT EXISTS rewards(id TEXT PRIMARY KEY,title TEXT NOT NULL,cost INTEGER NOT NULL,enabled INTEGER NOT NULL DEFAULT 1); CREATE TABLE IF NOT EXISTS redemptions(id TEXT PRIMARY KEY,reward TEXT NOT NULL REFERENCES rewards(id),member TEXT NOT NULL REFERENCES members(id),title TEXT NOT NULL,cost INTEGER NOT NULL,created INTEGER NOT NULL,status TEXT NOT NULL); CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS audit(id TEXT PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL,created INTEGER NOT NULL);");
    add('devices','mac','TEXT');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS device_mac ON devices(mac)');
    // Import legacy approvals exactly once; zero timestamp excludes them from recent rankings.
    for(const c of all("SELECT * FROM chores WHERE status='approved'"))run("INSERT OR IGNORE INTO ledger VALUES (?,?,?,?,?,?,?)",id(),c.member,c.xp,c.minutes,'chore','chore:'+c.id,c.approved_at||0);
    for(const [key,value] of Object.entries({dailyCap:180,startMinute:420,endMinute:1230}))run('INSERT OR IGNORE INTO settings VALUES (?,?)',key,String(value));
  });
  const settings=()=>Object.fromEntries(all('SELECT * FROM settings').map(r=>[r.key,Number(r.value)]));
  const log=(actor,action,target)=>run('INSERT INTO audit VALUES (?,?,?,?,?)',id(),actor,action,String(target),now());
  const entry=(member,xp,minutes,kind,reference)=>run('INSERT INTO ledger VALUES (?,?,?,?,?,?,?)',id(),member,xp,minutes,kind,reference,now());
  const wallet=member=>get('SELECT COALESCE(SUM(xp),0) xp, COALESCE(SUM(minutes),0) minutes FROM ledger WHERE member=?',member);
  const memberById=member=>{const m=get('SELECT id,name,role,username,enabled FROM members WHERE id=?',member);need(m,'Unknown member',404);return m};
  const admin=actor=>need(actor.role==='parent','Parent access required',403);
  const activeMember=member=>{const m=memberById(member);need(m.enabled,'Member disabled');return m};
  const reconcile=()=>run("UPDATE device_sessions SET status='expired' WHERE status='active' AND ends<=?",now());
  const populate=()=>{
    const c=calendar(now(),zone);
    for(const t of all('SELECT t.* FROM templates t JOIN members m ON m.id=t.member WHERE t.enabled=1 AND m.enabled=1')){
      const period=c[t.frequency];
      run("INSERT OR IGNORE INTO chores(id,member,title,xp,minutes,status,template,period) VALUES (?,?,?,?,?,'open',?,?)",id(),t.member,t.title,t.xp,t.minutes,t.id,period);
    }
  };
  const createMember=(name,username,password,role)=>{
    need(role==='parent'||role==='child','Invalid role');
    const member=id();run('INSERT INTO members(id,name,username,password,role) VALUES (?,?,?,?,?)',member,text(name),loginName(username),passwordHash(password),role);return member;
  };
  function bootstrap(name,username,password){
    return tx(()=>{need(!get("SELECT id FROM members WHERE role='parent' AND password IS NOT NULL"),'Parent already configured');const member=createMember(name,username,password,'parent');log(member,'bootstrap',member);return member});
  }
  function login(username,password){
    const m=get('SELECT * FROM members WHERE username=?',typeof username==='string'?username.toLowerCase().trim():'');
    need(verify(password,m?.password)&&m?.enabled,'Invalid credentials',401);
    return tx(()=>{run('DELETE FROM auth_sessions WHERE expires<=?',now());const token=randomBytes(32).toString('hex');run('INSERT INTO auth_sessions VALUES (?,?,?)',hash(token),m.id,now()+7*DAY);return token});
  }
  function authenticate(token){
    if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return null;
    return get('SELECT m.id,m.name,m.role FROM auth_sessions s JOIN members m ON m.id=s.member WHERE s.token=? AND s.expires>? AND m.enabled=1',hash(token),now())||null;
  }
  function logout(token){if(typeof token==='string')run('DELETE FROM auth_sessions WHERE token=?',hash(token))}
  const levels=[['Beginner',0],['Helper',250],['Achiever',750],['Household Hero',1500],['Family Champion',3000],['Legend',5000]];
  const rank=xp=>levels.filter(l=>xp>=l[1]).at(-1)[0];
  function state(actor){
    return tx(()=>{
      reconcile();populate();
      const c=calendar(now(),zone);
      const members=all('SELECT id,name FROM members WHERE enabled=1').map(m=>{
        const w=wallet(m.id);
        const rows=all("SELECT xp,created FROM ledger WHERE member=? AND xp>0 AND created>0",m.id);
        let week=0,month=0;const days=new Set();
        for(const r of rows){const d=calendar(r.created,zone);if(d.week===c.week)week+=r.xp;if(d.month===c.month)month+=r.xp;days.add(d.day)}
        const today=Date.parse(c.day+'T00:00:00Z');let cursor=days.has(c.day)?today:today-DAY,streak=0;
        while(days.has(isoDay(cursor))){streak++;cursor-=DAY}
        return {...m,xp:w.xp,week,month,level:rank(w.xp),streak,badges:[...(w.xp>=250?['First 250 XP']:[]),...(streak>=7?['Seven-day streak']:[])]};
      }).sort((a,b)=>b.xp-a.xp||a.name.localeCompare(b.name));
      const parent=actor.role==='parent';
      return {actor,mode:'simulation',zone,calendar:c,settings:settings(),wallet:wallet(actor.id),members,
        accounts:parent?all('SELECT id,name,username,role,enabled FROM members ORDER BY name'):[],
        chores:parent?all('SELECT * FROM chores ORDER BY rowid DESC LIMIT 500'):all('SELECT * FROM chores WHERE member=? ORDER BY rowid DESC LIMIT 500',actor.id),
        templates:parent?all('SELECT * FROM templates ORDER BY rowid DESC'):[],
        ledger:parent?all('SELECT * FROM ledger ORDER BY rowid DESC LIMIT 200'):all('SELECT * FROM ledger WHERE member=? ORDER BY rowid DESC LIMIT 100',actor.id),
        devices:parent?all('SELECT * FROM devices'):all('SELECT * FROM devices WHERE enabled=1 AND (owner IS NULL OR owner=?)',actor.id),
        sessions:parent?all('SELECT * FROM device_sessions ORDER BY rowid DESC LIMIT 100'):all('SELECT * FROM device_sessions WHERE member=? ORDER BY rowid DESC LIMIT 100',actor.id),
        rewards:parent?all('SELECT * FROM rewards'):all('SELECT * FROM rewards WHERE enabled=1'),
        redemptions:parent?all('SELECT * FROM redemptions ORDER BY rowid DESC LIMIT 100'):all('SELECT * FROM redemptions WHERE member=? ORDER BY rowid DESC LIMIT 100',actor.id),
        audit:parent?all('SELECT * FROM audit ORDER BY rowid DESC LIMIT 100'):[]};
    });
  }
  function gatewaySnapshot(){
    reconcile();
    return {version:1,generated:now(),devices:all("SELECT d.mac,d.enabled,s.ends FROM devices d LEFT JOIN device_sessions s ON s.device=d.id AND s.status='active' WHERE d.mac IS NOT NULL").map(d=>({mac:d.mac,enabled:!!d.enabled,until:d.ends??null}))};
  }
  function action(actor,route,b){
    need(b&&typeof b==='object'&&!Array.isArray(b),'Invalid request');
    return tx(()=>{
      reconcile();populate();
      const mine=actor.id;
      let target=b.id||'';
      switch(route){
        case 'members':admin(actor);target=createMember(b.name,b.username,b.password,b.role);break;
        case 'credentials':{
          admin(actor);const m=memberById(b.id);run('UPDATE members SET username=?,password=? WHERE id=?',loginName(b.username),passwordHash(b.password),m.id);run('DELETE FROM auth_sessions WHERE member=?',m.id);break;
        }
        case 'password':{
          const m=get('SELECT password FROM members WHERE id=?',mine);need(verify(b.current,m.password),'Incorrect current password',403);run('UPDATE members SET password=? WHERE id=?',passwordHash(b.password),mine);run('DELETE FROM auth_sessions WHERE member=?',mine);target=mine;break;
        }
        case 'member-status':{
          admin(actor);const m=memberById(b.id);need(m.id!==mine,'Cannot disable your own account');const enabled=integer(b.enabled,0,1);run('UPDATE members SET enabled=? WHERE id=?',enabled,m.id);if(!enabled){run('DELETE FROM auth_sessions WHERE member=?',m.id);run("UPDATE device_sessions SET status='stopped' WHERE member=? AND status='active'",m.id)}break;
        }
        case 'chores':{
          admin(actor);activeMember(b.member);const title=text(b.title),xp=integer(b.xp,0,1000),minutes=integer(b.minutes,0,1000);need(['once','day','week','month'].includes(b.frequency),'Invalid recurrence');target=id();
          if(b.frequency==='once')run('INSERT INTO chores(id,member,title,xp,minutes) VALUES (?,?,?,?,?)',target,b.member,title,xp,minutes);
          else{run('INSERT INTO templates(id,member,title,xp,minutes,frequency) VALUES (?,?,?,?,?,?)',target,b.member,title,xp,minutes,b.frequency);populate()}break;
        }
        case 'template-status':admin(actor);need(run('UPDATE templates SET enabled=? WHERE id=?',integer(b.enabled,0,1),b.id).changes,'Unknown template',404);break;
        case 'transition':{
          const c=get('SELECT * FROM chores WHERE id=?',b.id);need(c,'Unknown chore',404);
          if(b.action==='submit'){
            need(c.member===mine||actor.role==='parent','Not your chore',403);need(c.status==='open','Chore not open',409);run("UPDATE chores SET status='pending',note=? WHERE id=?",typeof b.note==='string'?b.note.slice(0,500):'',c.id);
          }else{
            admin(actor);need(c.status==='pending','Chore not pending',409);
            if(b.action==='approve'){run("UPDATE chores SET status='approved',approved_at=? WHERE id=?",now(),c.id);entry(c.member,c.xp,c.minutes,'chore','chore:'+c.id)}
            else if(b.action==='reject')run("UPDATE chores SET status='open' WHERE id=?",c.id);
            else throw new Problem('Unknown action');
          }break;
        }
        case 'adjust':{
          admin(actor);activeMember(b.member);const minutes=integer(b.minutes,-1000,1000);need(wallet(b.member).minutes+minutes>=0,'Insufficient balance',409);target=id();entry(b.member,0,minutes,'adjustment','adjust:'+target);break;
        }
        case 'devices':{
          admin(actor);const owner=b.owner||null;if(owner)activeMember(owner);need(['android','windows','xbox','tv','other'].includes(b.kind),'Invalid device type');target=id();run('INSERT INTO devices(id,name,owner,kind) VALUES (?,?,?,?)',target,text(b.name),owner,b.kind);break;
        }
        case 'device-binding':{
          admin(actor);const value=typeof b.mac==='string'?b.mac.trim().toLowerCase():'';
          need(/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/.test(value)&&!(parseInt(value.slice(0,2),16)&1)&&value!=='00:00:00:00:00:00','Invalid unicast MAC');
          const d=get('SELECT * FROM devices WHERE id=?',b.id);need(d,'Unknown device',404);
          need(!d.mac||d.mac===value,'Existing bindings cannot be replaced; use physical administrator recovery');
          run('UPDATE devices SET mac=? WHERE id=?',value,b.id);break;
        }
        case 'device-status':{
          admin(actor);const enabled=integer(b.enabled,0,1);need(run('UPDATE devices SET enabled=? WHERE id=?',enabled,b.id).changes,'Unknown device',404);if(!enabled)run("UPDATE device_sessions SET status='stopped' WHERE device=? AND status='active'",b.id);break;
        }
        case 'start-session':{
          const d=get('SELECT * FROM devices WHERE id=? AND enabled=1',b.device);need(d,'Unknown device',404);need(!d.owner||d.owner===mine,'Device belongs to another member',403);
          const minutes=integer(b.minutes,1,240),s=settings(),time=now(),c=calendar(time,zone);
          need(c.minute>=s.startMinute&&c.minute+minutes<=s.endMinute,'Outside permitted hours',409);
          need(!get("SELECT id FROM device_sessions WHERE status='active' AND (device=? OR member=?)",d.id,mine),'An active session already exists',409);
          const used=all('SELECT started,ends FROM device_sessions WHERE member=? AND started>=?',mine,time-2*DAY).filter(x=>calendar(x.started,zone).day===c.day).reduce((sum,x)=>sum+Math.round((x.ends-x.started)/60000),0);
          need(used+minutes<=s.dailyCap,'Daily session cap exceeded',409);need(wallet(mine).minutes>=minutes,'Not enough minutes',409);
          target=id();entry(mine,0,-minutes,'session','session:'+target);run("INSERT INTO device_sessions VALUES (?,?,?,?,?,'active')",target,d.id,mine,time,time+minutes*60000);break;
        }
        case 'stop-session':{
          const s=get('SELECT * FROM device_sessions WHERE id=?',b.id);need(s,'Unknown session',404);need(s.member===mine||actor.role==='parent','Not your session',403);need(s.status==='active','Session not active',409);run("UPDATE device_sessions SET status='stopped' WHERE id=?",s.id);break;
        }
        case 'settings':{
          admin(actor);const values={dailyCap:integer(b.dailyCap,0,1440),startMinute:integer(b.startMinute,0,1439),endMinute:integer(b.endMinute,1,1440)};need(values.startMinute<values.endMinute,'Start must precede end');for(const [k,v] of Object.entries(values))run('UPDATE settings SET value=? WHERE key=?',String(v),k);target='schedule';break;
        }
        case 'rewards':admin(actor);target=id();run('INSERT INTO rewards(id,title,cost) VALUES (?,?,?)',target,text(b.title),integer(b.cost,1,1000));break;
        case 'reward-status':admin(actor);need(run('UPDATE rewards SET enabled=? WHERE id=?',integer(b.enabled,0,1),b.id).changes,'Unknown reward',404);break;
        case 'redeem':{
          const r=get('SELECT * FROM rewards WHERE id=? AND enabled=1',b.id);need(r,'Reward unavailable',404);need(wallet(mine).minutes>=r.cost,'Not enough credits',409);target=id();entry(mine,0,-r.cost,'reward','reward:'+target);run("INSERT INTO redemptions VALUES (?,?,?,?,?,?,'pending')",target,r.id,mine,r.title,r.cost,now());break;
        }
        case 'fulfill':{
          admin(actor);const r=get("SELECT * FROM redemptions WHERE id=? AND status='pending'",b.id);need(r,'Redemption not pending',409);need(['fulfilled','cancelled'].includes(b.status),'Invalid status');run('UPDATE redemptions SET status=? WHERE id=?',b.status,r.id);if(b.status==='cancelled')entry(r.member,0,r.cost,'refund','refund:'+r.id);break;
        }
        default:throw new Problem('Unknown action',404);
      }
      log(mine,route,target);return {ok:true,id:target};
    });
  }
  return {db,bootstrap,login,authenticate,logout,state,action,gatewaySnapshot,close:()=>db.close(),backup:path=>run('VACUUM INTO ?',path)};
}
