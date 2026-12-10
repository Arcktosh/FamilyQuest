const $=id=>document.getElementById(id);
const node=(tag,value,cls)=>{const n=document.createElement(tag);n.textContent=value;if(cls)n.className=cls;return n};
let state=null,tab='quests',busy=false;
function message(value){$('message').textContent=value}
async function api(route,data){
  const res=await fetch('/api/'+route,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const value=await res.json();if(!res.ok){const e=Error(value.error);e.status=res.status;throw e}return value;
}
function showLogin(){state=null;$('login').hidden=false;$('dashboard').hidden=true;$('logout').hidden=true}
async function refresh(){try{state=await api('state');render()}catch(e){if(e.status===401)showLogin();else message(e.message)}}
async function act(route,data){if(busy)return false;busy=true;try{await api(route,data);await refresh();message('Saved');return true}catch(e){message(e.message);if(e.status===401)showLogin();return false}finally{busy=false}}
function bind(id,route,numbers=[],convert=null){
  $(id).addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget,b=Object.fromEntries(new FormData(f));for(const key of numbers)b[key]=Number(b[key]);if(convert)convert(b);if(await act(route,b)){for(const input of f.querySelectorAll('input[type=password]'))input.value=''}});
}
const name=id=>state.accounts.find(m=>m.id===id)?.name||state.members.find(m=>m.id===id)?.name||'Former member';
const deviceName=id=>state.devices.find(d=>d.id===id)?.name||'Device';
const formatTime=n=>new Date(n).toLocaleString(undefined,{timeZone:state.zone});
const action=(title,route,data)=>{const b=node('button',title);b.type='button';b.onclick=()=>act(route,data);return b};
function list(id,rows,make){const el=$(id);el.replaceChildren();if(!rows.length)el.append(node('p','Nothing to show yet.'));else rows.forEach(r=>el.append(make(r)))}
function item(title,desc,buttons=[]){const el=node('div','','item'),info=node('div','');info.append(node('strong',title),node('p',desc));el.append(info);const actions=node('div','','actions');buttons.forEach(b=>actions.append(b));el.append(actions);return el}
function select(id,rows,shared=false){const el=$(id),previous=el.value;el.replaceChildren();if(shared){const o=node('option','Shared household device');o.value='';el.append(o)}for(const r of rows){const o=node('option',r.name);o.value=r.id;el.append(o)}if([...el.options].some(o=>o.value===previous))el.value=previous}
function showTab(next){tab=next;for(const p of document.querySelectorAll('[data-panel]'))p.hidden=p.dataset.panel!==tab;for(const b of document.querySelectorAll('[data-tab]'))b.setAttribute('aria-current',String(b.dataset.tab===tab))}
function ranks(){if(!state)return;const period=$('period').value;const rows=[...state.members].sort((a,b)=>b[period]-a[period]||a.name.localeCompare(b.name));list('ranks',rows,(m)=>item((rows.indexOf(m)+1)+'. '+m.name,m[period]+' XP · '+m.level+' · '+m.streak+' day streak '+m.badges.join(' · ')))}
function render(){
  $('login').hidden=true;$('dashboard').hidden=false;$('logout').hidden=false;
  $('gatewayNotice').textContent=({simulation:'Simulation only — no network access control.',observe:'Discovery only — firewall not armed.',trial:'Gateway trial — check physical connectivity.',active:'Gateway armed — check actual device connectivity.',unknown:'Gateway status unavailable; contact a parent.',error:'Gateway reports an error; contact a parent.'})[state.mode]||'Gateway status unknown';
  const parent=state.actor.role==='parent';$('adminTab').hidden=!parent;if(tab==='admin'&&!parent)tab='quests';showTab(tab);
  const me=state.members.find(m=>m.id===state.actor.id);$('hello').textContent='Hello, '+state.actor.name;$('balance').textContent=state.wallet.minutes+' min';$('level').textContent=me.level;$('streak').textContent=me.xp+' XP · '+me.streak+' day streak';
  ranks();
  list('questList',state.chores,c=>{
    const buttons=[];if(c.status==='open'&&(c.member===state.actor.id||parent))buttons.push(action('Submit completion','transition',{id:c.id,action:'submit'}));
    if(parent&&c.status==='pending')buttons.push(action('Approve','transition',{id:c.id,action:'approve'}),action('Return','transition',{id:c.id,action:'reject'}));
    return item(c.title,name(c.member)+' · '+c.xp+' XP · '+c.minutes+' min · '+c.status+(c.period?' · '+c.period:''),buttons)
  });
  select('playDevice',state.devices.filter(d=>d.enabled&&(!d.owner||d.owner===state.actor.id)));
  list('sessionList',state.sessions,s=>item(deviceName(s.device)+' · '+s.status,name(s.member)+' · Ends '+formatTime(s.ends),s.status==='active'?[action('Stop','stop-session',{id:s.id})]:[]));
  list('rewardList',state.rewards.filter(r=>r.enabled),r=>item(r.title,r.cost+' minutes',[action('Redeem','redeem',{id:r.id})]));
  list('redemptionList',state.redemptions,r=>item(r.title,name(r.member)+' · '+r.cost+' min · '+r.status,parent&&r.status==='pending'?[action('Fulfill','fulfill',{id:r.id,status:'fulfilled'}),action('Cancel and refund','fulfill',{id:r.id,status:'cancelled'})]:[]));
  list('ledgerList',state.ledger.filter(r=>r.member===state.actor.id),r=>item(r.kind,r.xp+' XP · '+r.minutes+' minutes · '+(r.created?formatTime(r.created):'Imported')));
  if(!parent)return;
  const enabled=state.accounts.filter(m=>m.enabled);select('choreMember',enabled);select('adjustMember',enabled);select('credentialMember',state.accounts);select('deviceOwner',enabled,true);
  list('accountList',state.accounts,m=>item(m.name,m.role+' · '+(m.username||'Credentials required')+' · '+(m.enabled?'Enabled':'Disabled'),m.id===state.actor.id?[]:[action(m.enabled?'Disable':'Enable','member-status',{id:m.id,enabled:m.enabled?0:1})]));
  list('templateList',state.templates,t=>item(t.title,name(t.member)+' · '+t.frequency,[action(t.enabled?'Pause':'Resume','template-status',{id:t.id,enabled:t.enabled?0:1})]));
  select('bindingDevice',state.devices.filter(d=>!d.mac));
  list('discoveredDevices',state.gateway?.devices||[],d=>item(d.mac,d.addresses.join(', ')));
  $('gatewayDetails').textContent=state.gateway?.error||('Policy: '+(state.gateway?.unknownPolicy||'not configured'));
  list('deviceList',state.devices,d=>item(d.name,d.kind+' · '+(d.owner?name(d.owner):'Shared')+' · '+(d.mac||'Unbound'),[action(d.enabled?'Disable':'Enable','device-status',{id:d.id,enabled:d.enabled?0:1})]));
  list('manageRewards',state.rewards,r=>item(r.title,r.cost+' minutes',[action(r.enabled?'Disable':'Enable','reward-status',{id:r.id,enabled:r.enabled?0:1})]));
  list('auditList',state.audit,a=>item(a.action,name(a.actor)+' · '+formatTime(a.created)));
  const f=$('settingsForm');if(!f.contains(document.activeElement)){f.elements.dailyCap.value=state.settings.dailyCap;const clock=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');f.elements.start.value=clock(state.settings.startMinute);f.elements.end.value=clock(Math.min(state.settings.endMinute,1439))}
}
$('loginForm').onsubmit=async e=>{e.preventDefault();try{await api('login',Object.fromEntries(new FormData(e.currentTarget)));$('loginForm').reset();message('');await refresh()}catch(err){message(err.message)}};
$('logout').onclick=async()=>{try{await api('logout',{});showLogin();message('Signed out')}catch(e){message(e.message)}};
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>showTab(b.dataset.tab));$('period').onchange=ranks;
bind('memberForm','members');bind('credentialsForm','credentials');bind('passwordForm','password');bind('choreForm','chores',['xp','minutes']);bind('adjustForm','adjust',['minutes']);bind('deviceForm','devices');bind('bindingForm','device-binding');bind('startForm','start-session',['minutes']);bind('rewardForm','rewards',['cost']);
bind('settingsForm','settings',['dailyCap'],b=>{const mins=s=>{const [h,m]=s.split(':').map(Number);return h*60+m};b.startMinute=mins(b.start);b.endMinute=mins(b.end)});
refresh();setInterval(()=>{if(state&&!busy&&!document.hidden)refresh()},30000);
if('serviceWorker' in navigator&&window.isSecureContext)navigator.serviceWorker.register('/sw.js').catch(()=>{});
