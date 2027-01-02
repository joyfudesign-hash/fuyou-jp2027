import {firebaseConfig} from './config.js?v=461';
const $=id=>document.getElementById(id),game=()=>globalThis.NekoGame461;
const validCode=s=>/^\d{6}$/.test(s||''),key='neko-r5261-room',prefix='r461/rooms/';
let db,auth,ref,set,get,onValue,serverTimestamp,runTransaction,onDisconnect,uid='',online=false,offset=0,busy=false,room='',data=null,packet=null,seat=-1,roster=[],acks={},round=1,generation=0,unsub=null,seq=-1,writing=null,recovering=false,conflict=false,entered=false,starting=false,lastSend=0,lastSignature='',lastTurn='',lastGoal=500;
let sendTicket=null;let frames=[],painted=null,lastPaint=null,lastAudio=0,queue=[],inFlight=null,sendBusy=false,counter=0,lastInput=0,preview=null,joinAt=0,lastUi='',previewUntil=0,pendingRestart=false,pendingLeave=false,lastPacketAt=0;
const host=()=>!!data&&data.host===uid;
const myPlayer=()=>roster.indexOf(seat);
const now=()=>performance.now();
// Use a generous freshness window for an established stream; a reconnect still
// rejects a genuinely stale server snapshot. No timestamp or identity leaves diagnostics.
const fresh=()=>!!packet&&Date.now()+offset-packet.sent<12000;
const stats={writes:0,payloadCharsSent:0,writeMs:0,maxWriteMs:0,writeErrors:0,reads:0,parsed:0,duplicates:0,payloadCharsReceived:0,commands:0,commandErrors:0,acks:0,maxAckMs:0,maxFrameGap:0,pauses:0};
let events=[],lastReason='',lastLoop=0,lastInputError=null,lastUiState='',lastDiagnostic=-Infinity,rejectedWrite=null,readyKey='';
const record=(kind,details={})=>{events.push({at:Math.round(now()),kind,...details});if(events.length>200)events.shift();};
function waitReason(){
 if(!room||!entered)return '';
 if(!online)return 'offline';
 if(conflict)return 'host-conflict';
 if(recovering)return 'recovering';
 if(!active())return 'starting';
 if(host()&&writing&&now()-writing.at>8000)return 'write-stalled';
 if(!host()&&!fresh())return 'snapshot-stale';
 return '';
}
function noteWait(reason){
 if(reason===lastReason)return;
 if(reason){stats.pauses++;record('wait',{reason});}else if(lastReason)record('resume',{reason:lastReason});
 lastReason=reason;
}
// Keep one anonymous completed-session report per tab, separate from live counters.
const diagnosticKey='neko-r5261-last-diagnostics';
let archivedDiagnostics=null;
try{
 const previous=JSON.parse(sessionStorage.getItem(diagnosticKey)||'null');
 if(previous?.version==='5.26.1'&&previous.players>=2&&previous.seat>=1&&previous.stats&&Array.isArray(previous.events))archivedDiagnostics=previous;
}catch{}
function currentDiagnostics(){
 if(!entered||myPlayer()<0||roster.length<2)return null;
 return {version:'5.26.1',seat:myPlayer()+1,role:host()?'host':'guest',players:roster.length,reason:waitReason()||lastReason,stats:{...stats},events:events.slice()};
}
function archiveDiagnostics(){
 const report=currentDiagnostics();if(!report)return;
 archivedDiagnostics=report;
 try{sessionStorage.setItem(diagnosticKey,JSON.stringify(report));}catch{}
}
function diagnostics(){return currentDiagnostics()||archivedDiagnostics;}
function wakeEvent(status){if(entered&&['granted','released','hidden','denied','unsupported'].includes(status))record('screen-wake',{status});}

function resetDiagnostics(){for(const k of Object.keys(stats))stats[k]=0;events=[];lastReason='';lastLoop=0;lastInputError=null;lastUiState='';lastDiagnostic=-Infinity;rejectedWrite=null;readyKey='';}
function diagnosticFrame(ts){if(lastLoop)stats.maxFrameGap=Math.max(stats.maxFrameGap,Math.round(ts-lastLoop));lastLoop=ts;}

const active=()=>!!packet&&!['lobby','starting'].includes(packet.phase);
const available=()=>!!(room&&entered&&!waitReason());
const actor=()=>host()?roster[game().state().player]:packet?.actor;
const myTurn=()=>actor()===seat&&seat>=0;
let presenceBusy=false,presencePending=false,lastPresence=0,presenceSig='',disconnectHook=null,wireTurn=-1,waitSince=0,waitActor=-1;
const presenceRecord=i=>data?.presence?.[i];
const presenceAlive=i=>{const p=presenceRecord(i);return !!(p&&p.visible===true&&Number.isFinite(p.at)&&Date.now()+offset-p.at<10000);};
function clockReady(serial){
 if(!host()||!available())return false;
 const i=actor();
 if(i===seat){const ok=!document.hidden&&(game().viewReady()||game().state().clockRunning);noteWait(ok?'':'host-hidden');return ok;}
 const p=presenceRecord(i),key=generation+':'+serial+':'+i;
 // Readiness is a one-time acknowledgement of each new turn. Afterwards
 // a normal delayed heartbeat must not reset it; absence/hidden still pauses.
 if(!presenceAlive(i)){readyKey='';noteWait('player-offline');return false;}
 if(p.ready===true&&p.turn===serial&&p.gen===generation)readyKey=key;
 const ready=readyKey===key;
 if(!ready)noteWait('turn-ready');else noteWait('');
 return ready;
}
function canSkip(){
 if(!host()||!available()||game().state().phase!=='aim'||game().state().goalCount||actor()===seat)return false;
 const i=actor();if(waitActor!==i){waitActor=i;waitSince=0;}
 if(presenceAlive(i)){waitSince=0;return false;}
 if(!waitSince)waitSince=Date.now();
 return Date.now()-waitSince>=20000;
}
async function presence(force=false){
 if(!room||!entered||!online||seat<0)return;
 if(presenceBusy){presencePending=presencePending||force;return;}
 const me=game().state(),turn=host()?me.turnSerial:wireTurn;
 const ready=!!(!document.hidden&&me.turnSerial===turn&&(game().viewReady()||(myTurn()&&me.clockRunning)));
 const sig=[turn,generation,ready,!document.hidden].join(':');
 if(!force&&sig===presenceSig&&Date.now()-lastPresence<2000)return;
 const id=room,i=seat,gen=generation;presenceBusy=true;presenceSig=sig;lastPresence=Date.now();
 try{
  if(!disconnectHook&&onDisconnect){const hook=onDisconnect(rr(id,'/presence/'+i));await hook.set({at:serverTimestamp(),ready:false,visible:false,turn:-1,gen});if(room!==id){try{await hook.cancel()}catch{}return;}disconnectHook=hook;}
  if(room===id)await set(rr(id,'/presence/'+i),{at:serverTimestamp(),ready,visible:!document.hidden,turn,gen});
 }catch{presenceSig='';}
 finally{presenceBusy=false;if(presencePending){presencePending=false;void presence(true);}}
}

const canAct=()=>available()&&actor()===seat&&!['over','won'].includes(host()?game().state().phase:packet.phase)&&(host()||!!painted&&painted.player===myPlayer()&&!['over','won'].includes(painted.phase)&&!queue.some(c=>c.kind==='drop'||c.kind==='rescue')&&!['drop','rescue'].includes(inFlight?.kind));
const canRescue=i=>available()&&myPlayer()===i&&game().rescueAllowed(i)&&(!host()?packet.phase==='over':true)&&!queue.length&&!inFlight;
const status=t=>{$('netStatus').textContent=t};
const err=e=>status('操作未完成，'+(e?.message||e));
const rr=(id=room,suffix='')=>ref(db,prefix+id+suffix);
const slots=v=>Object.keys(v?.seats||{}).map(Number).filter(i=>Number.isInteger(i)&&i>=0&&i<=3&&typeof v.seats[i]==='string').sort((a,b)=>a-b);
const findSeat=v=>slots(v).find(i=>v.seats[i]===uid)??-1;
const saved=()=>{try{return JSON.parse(localStorage.getItem(key)||'null')}catch{return null}};
const remember=()=>{try{localStorage.setItem(key,JSON.stringify({id:room,uid}))}catch{}};
const forget=()=>{try{localStorage.removeItem(key)}catch{}};
const emptyEnvelope=()=>({roster:[],acks:{},gen:0,goal:lastGoal,game:null});
function parse(p){
 if(!p||!Number.isInteger(p.seq)||!Number.isInteger(p.round)||!Number.isFinite(p.sent)||!['lobby','starting','aim','fall','resolve','over','won'].includes(p.phase)||![-1,0,1,2,3].includes(p.actor))throw Error('房間版本不符');
 const q=JSON.parse(p.payload);
 if(q?.release!==526){const e=Error('房間版本不同，請所有玩家更新至 Round 5.26 系列並重新開房');e.code='RELEASE_MISMATCH';throw e;}
 if(!q||!Array.isArray(q.roster)||!q.acks||!Number.isInteger(q.gen))throw Error('房間狀態不完整');
 if(!['lobby','starting'].includes(p.phase)){
  if(!game().valid(q.game)||q.game.phase!==p.phase||q.roster.length!==q.game.players||new Set(q.roster).size!==q.roster.length||!q.roster.every(x=>[0,1,2,3].includes(x))||p.actor!==(p.phase==='over'||p.phase==='won'?-1:q.roster[q.game.player]))throw Error('遊戲狀態不完整');
 }
 return q;
}
const validAvatar=a=>Number.isInteger(a)&&a>=0&&a<10;
const avatarAt=(v,i)=>v?.avatars?.[i];
const avatarReady=v=>{const ids=slots(v).map(i=>avatarAt(v,i));return ids.every(validAvatar)&&new Set(ids).size===ids.length;};
const avatarUrl=a=>'./assets/avatar-'+a+'.png';
const usedAvatars=()=>new Set(slots(data).filter(i=>i!==seat).map(i=>avatarAt(data,i)).filter(validAvatar));
let avatarPicking=false,avatarBusy=false,avatarRetry=0;
function preferredAvatar(){try{const a=localStorage.getItem('neko-avatar');return a!==null&&validAvatar(+a)?+a:null}catch{return null}}
async function chooseAvatar(a,automatic=false){
 if(avatarBusy||!online||!room||seat<0||packet?.phase!=='lobby'||!validAvatar(a)||usedAvatars().has(a))return;
 const id=room,i=seat;avatarBusy=true;ui();
 try{await set(rr(id,'/avatars/'+i),a);if(room!==id)return;
  if(!automatic){try{localStorage.setItem('neko-avatar',String(a))}catch{}avatarPicking=false;status('房間已就緒');}
 }catch(e){if(room===id){if(!automatic)status('此頭像可能已被選走，請再試一次');avatarRetry=Date.now()+600;}}
 finally{avatarBusy=false;if(room===id){lastUi='';ui();}}
}
function ensureAvatar(){
 if(avatarBusy||!online||!room||seat<0||packet?.phase!=='lobby'||validAvatar(avatarAt(data,seat))&&!usedAvatars().has(avatarAt(data,seat))||Date.now()<avatarRetry)return;
 const used=usedAvatars(),preferred=preferredAvatar(),a=validAvatar(preferred)&&!used.has(preferred)?preferred:Array.from({length:10},(_,i)=>i).find(i=>!used.has(i));
 if(validAvatar(a))void chooseAvatar(a,true);
}
const seatColors=['#64ac96','#e2af64','#df8fa4','#85a7d4'];
function ui(){
 const inRoom=!!room,waiting=inRoom&&!entered,ss=slots(data);
 $('netEntry').hidden=inRoom;$('netWaiting').hidden=!waiting;
 $('netCreate').disabled=!online||!uid||busy||inRoom;$('netJoin').disabled=$('netCreate').disabled;
 $('netRoomCode').textContent=room;
 $('netStart').hidden=!host();$('netStart').disabled=!online||busy||starting||avatarBusy||ss.length<2||!avatarReady(data)||packet?.phase!=='lobby';
 $('avatarPicker').hidden=!waiting||!avatarPicking||packet?.phase!=='lobby';
 $('netLeave').disabled=busy||starting;
 const sig=JSON.stringify([ss,seat,host(),ss.map(i=>avatarAt(data,i)),avatarPicking,avatarBusy,packet?.phase]);
 if(lastUi!==sig){
  lastUi=sig;$('netSeats').replaceChildren();
  for(let i=0;i<4;i++){
   const box=document.createElement('div');box.className='seat'+(ss.includes(i)?' filled':'');
   const own=i===seat&&ss.includes(i)&&packet?.phase==='lobby';const c=document.createElement(own?'button':'div');c.className='avatar';box.style.setProperty('--seat',seatColors[Math.max(0,ss.indexOf(i))]);
   c.innerHTML=ss.includes(i)&&validAvatar(avatarAt(data,i))?'<img src="'+avatarUrl(avatarAt(data,i))+'" alt="玩家頭像">':ss.includes(i)?'<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="16" r="9" fill="currentColor"/><path d="M8 39c0-10 7-15 16-15s16 5 16 15q-16 9-32 0" fill="currentColor"/></svg>':'<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 15v18M15 24h18" stroke="currentColor" stroke-width="4" stroke-linecap="round"/></svg>';
   if(own){c.setAttribute('aria-label','選擇自己的頭像');c.onclick=()=>{avatarPicking=!avatarPicking;ui();};}
   const label=document.createElement('div');label.textContent=ss.includes(i)?(i===0?'主揪':'玩家 '+(ss.indexOf(i)+1))+(i===seat?'（你）':''):'空位';box.append(c,label);$('netSeats').append(box);
  }
  $('avatarOptions').replaceChildren();if(avatarPicking){const used=usedAvatars();for(let a=0;a<10;a++){const b=document.createElement('button');b.innerHTML='<img src="'+avatarUrl(a)+'" alt="頭像 '+(a+1)+'">';b.disabled=avatarBusy||used.has(a);b.classList.toggle('selected',avatarAt(data,seat)===a);b.onclick=()=>void chooseAvatar(a);$('avatarOptions').append(b);}}
 }
 $('netWaitingText').textContent=ss.length+' / 4 人'+(host()?' · '+(packet?.phase==='starting'?'正在開局…':'至少兩人即可開始'):'');
 $('netGuestWait').hidden=!waiting||host();$('netGuestWait').textContent=packet?.phase==='starting'?'正在開局…':'等待主揪開始遊戲中⋯';
 if(entered)game().ui();else if(waiting)queueMicrotask(ensureAvatar);
}
function syncUi(force=false){
 if(!entered)return;
 const me=game().state(),sig=[available(),myTurn(),canAct(),canRescue(myPlayer()),me.clockWaiting,me.phase,me.player,me.turnSerial,canSkip(),queue.length>0,!!inFlight].join(':');
 if(force||lastUiState!==sig){lastUiState=sig;game().ui();}
}
function clearInputs(){queue=[];inFlight=null;counter=0;preview=null;previewUntil=0;sendTicket=null;sendBusy=false;lastInput=0;}
function resetSession(){
 archiveDiagnostics();
 if(disconnectHook){void disconnectHook.cancel().catch(()=>{});disconnectHook=null;}presenceSig='';lastPresence=0;wireTurn=-1;waitSince=0;waitActor=-1;presencePending=false;
 if(unsub)unsub();unsub=null;room='';data=packet=null;seat=-1;roster=[];acks={};round=1;generation=0;seq=-1;writing=null;recovering=conflict=entered=starting=false;frames=[];painted=lastPaint=null;lastAudio=0;lastSignature='';lastTurn='';lastSend=0;lastPacketAt=0;pendingRestart=pendingLeave=false;clearInputs();lastUi='';avatarPicking=false;avatarRetry=0;resetDiagnostics();
}
function enter(q){
 if(!q.game||roster.indexOf(seat)<0){status('這局已開始，請等待下一個房間。');return;}
 puffStarts.clear();entered=true;lastAudio=q.game.soundSeq;painted=q.game;frames=[];lastPaint=null;
 game().enter(q.game.players,q.game.selectedGoal,q.game);wireTurn=q.game.turnSerial;ui();void presence(true);
}
function mount(id,v){
 resetSession();room=id;remember();game().lobby();receive(v,true);
 const target=id;unsub=onValue(rr(id),snap=>{if(room===target)receive(snap.val())},e=>{if(room===target){if(/permission.denied/i.test(e.code||e.message)){detach();status('房間已關閉，請重新加入。');}else{recovering=true;err(e);ui()}}});
}
function receive(v,initial=false){
 if(!v||findSeat(v)<0||!v.state){if(room){status('房間已關閉或身分不符');detach();}return;}
 const p=v.state;
 data=v;seat=findSeat(v);stats.reads++;
 if(!initial&&host()&&entered&&writing?.direct&&p.seq===writing.n&&p.payload===writing.payload){stats.duplicates++;return;}
 if(p.seq<seq)return;
 if(p.seq===seq&&!initial){stats.duplicates++;if(!entered)ui();return;}
 let q;try{q=parse(p);stats.parsed++;stats.payloadCharsReceived+=p.payload.length;}catch(e){record('invalid-state');err(e);return;}
 if(host()&&entered&&!recovering&&!initial&&p.seq>seq&&(p.seq!==writing?.n||writing?.direct&&p.payload!==writing.payload)){conflict=true;record('host-conflict');syncUi(true);return;}
 const old=packet,oldGen=generation,oldRound=round;const gap=now()-lastPacketAt;lastPacketAt=now();
 packet=p;seq=p.seq;round=p.round;generation=q.gen;roster=q.roster;acks=q.acks;wireTurn=q.game?.turnSerial??-1;
 if(oldRound!==round||oldGen!==generation){waitSince=0;waitActor=-1;clearInputs();if(oldGen!==generation){frames=[];lastPaint=null;}}
 counter=Math.max(counter,acks[seat]||0,data.input?.[seat]?.round===round?data.input[seat].n:0);
 if(p.phase==='lobby'){status('房間已就緒');ui();return;}
 if(p.phase==='starting'){status('正在開局…');ui();if(host())void finishStart();return;}
 if(!entered){enter(q);if(!entered)return;}
 else if(!host()){
  // Do not play on reception: the displayed physics intentionally trails by 140 ms.
  acknowledge();
 }
 if(!host()){
  const queued=data.input?.[seat];if(!inFlight&&queued?.round===round&&queued.n>(acks[seat]||0)&&(p.actor===seat||p.phase==='over')){
   try{const args=JSON.parse(queued.args);inFlight={...queued,args};if(['aim','drop'].includes(queued.kind)&&args.target!=='bird')preview={x:args.x,a:args.a};}catch{}
  }
  const at=now();if(frames.length&&frames.at(-1).s.stageIndex!==q.game.stageIndex){frames=[];lastPaint=null;}if(frames.length&&at-frames.at(-1).at>240){frames=[{s:frames.at(-1).s,at:at-100}];}
  frames.push({s:q.game,at,audioFresh:gap<2800&&Date.now()+offset-p.sent<1500});if(frames.length>12)frames.shift();
 }else if(initial){lastSignature='';lastTurn=turnKey(q.game);lastSend=now();}
 if(!old||old.phase!==p.phase||old.actor!==p.actor||old.round!==p.round||!entered)ui();
 if(!old||old.actor!==p.actor||old.round!==p.round||oldGen!==generation)void presence(true);
}
function acknowledge(){
 if(inFlight&&(acks[seat]||0)>=inFlight.n){
  stats.acks++;if(inFlight.at)stats.maxAckMs=Math.max(stats.maxAckMs,Math.round(now()-inFlight.at));
  inFlight=null;lastInputError=null;if(!queue.some(c=>c.kind==='aim'||c.kind==='drop'))previewUntil=now()+150;
 }
}
function turnKey(s){return s.turnSerial+':'+s.player+':'+(['over','won'].includes(s.phase)?s.phase:'live');}
const puffStarts=new Map();
function render(ts){
 if(!entered||host()||!frames.length)return;
 diagnosticFrame(ts);noteWait(waitReason()||(!game().state().clockWaiting?'':'turn-ready'));
 const t=ts-140;while(frames.length>1&&frames[1].at<=t)frames.shift();
 const a=frames[0],b=frames[1];let s=a.s;
 if(b&&t>a.at){
  const f=Math.max(0,Math.min(1,(t-a.at)/(b.at-a.at))),mix=(x,y)=>x+(y-x)*f,norm=v=>Math.atan2(Math.sin(v),Math.cos(v)),map=new Map(a.s.rows.map(r=>[r[0],r]));
  // Pending pieces are new instances across a turn, placement, or reward change.
  // Only interpolate the position and rotation of the SAME pending instance.
  const sameAim=a.s.phase==='aim'&&b.s.phase==='aim'&&a.s.turnSerial===b.s.turnSerial&&a.s.player===b.s.player&&a.s.now===b.s.now&&a.s.placingReward===b.s.placingReward&&a.s.stageIndex===b.s.stageIndex;
  const bird=b.s.bird,previous=a.s.bird;
  let flying=bird;
  if(bird&&bird.serial===previous?.serial){
   if(bird.mode===previous.mode){flying={...bird,age:mix(previous.age,bird.age)};if(bird.species==='eagle'&&(bird.mode==='rest'||bird.mode==='in'&&bird.id)){flying.x=mix(previous.x,bird.x);flying.y=mix(previous.y,bird.y);flying.tilt=mix(previous.tilt||0,bird.tilt||0);}}
   else{
    const age=bird.age-(b.at-t)/1000;
    flying=age>=0?{...bird,age}:{...previous,age:previous.age+(t-a.at)/1000};
   }
  }
  const rockMap=new Map(a.s.gravel.map(r=>[r[0],r]));
  const gravel=b.s.gravel.map(r=>{
   const q=rockMap.get(r[0]);if(!q)return r;
   return [r[0],mix(q[1],r[1]),mix(q[2],r[2]),q[3]+norm(r[3]-q[3])*f,...r.slice(4)];
  });
  s={...b.s,gravel,bird:flying,camera:mix(a.s.camera,b.s.camera),aim:sameAim?mix(a.s.aim,b.s.aim):b.s.aim,angle:sameAim?a.s.angle+norm(b.s.angle-a.s.angle)*f:b.s.angle,rows:b.s.rows.map(r=>{const q=map.get(r[0]);if(!q)return r;return [r[0],r[1],mix(q[2],r[2]),mix(q[3],r[3]),q[4]+norm(r[4]-q[4])*f,...r.slice(5)];})};
  if(bird?.cargo&&bird.serial===previous?.serial&&!previous.cargo&&!flying?.cargo){
   const survivors=new Map(s.rows.map(r=>[r[0],r]));
   s={...a.s,bird:flying,camera:s.camera,gravel:s.gravel,rows:a.s.rows.map(r=>survivors.get(r[0])||r)};
  }
 }
 // Physics disappears on the host at impact. Finish the observer's last
 // interpolated approach, then start the same puff and sound together.
 const bursts=(a.s.effects||[]).filter(e=>e.kind==='poof'&&e.parts?.length);
 const arriving=b&&(b.s.effects||[]).filter(e=>e.kind==='poof'&&e.parts?.length);
 if(arriving?.length&&t>a.at){
  const ids=new Set(s.rows.map(r=>r[0])),f=(t-a.at)/(b.at-a.at);
  for(const e of arriving)for(const [id,,x,y,angle] of e.parts){
   if(ids.has(id))continue;
   const r=a.s.rows.find(v=>v[0]===id);if(!r)continue;
   const row=r.slice();
   row[2]+=f*(x-r[2]);row[3]+=f*(y-r[3]);row[4]+=f*(angle-r[4]);
   s.rows.push(row);ids.add(id);
  }
 }
 for(const id of puffStarts.keys())if(!bursts.some(e=>e.parts[0][0]===id))puffStarts.delete(id);
 if(bursts.length||arriving?.length){
  const effects=(s.effects||[]).filter(e=>e.kind!=='poof');
  for(const e of bursts){
   const id=e.parts[0][0];
   if(!puffStarts.has(id))puffStarts.set(id,a.at-(a.audioFresh&&e.t<.18?0:e.t*1000));
   const age=Math.max(0,(t-puffStarts.get(id))/1000);
   if(age<.53)effects.push({...e,t:age});
  }
  s={...s,effects};
 }
 if(previewUntil&&ts>=previewUntil&&!inFlight&&!queue.some(c=>c.kind==='aim'||c.kind==='drop')){preview=null;previewUntil=0;lastPaint=null;}
 if(s!==lastPaint||preview){
  lastPaint=s;painted=s;game().load(s,true,preview);
 }
 // Discrete audio event time agrees with the rendered snapshot, not newer interpolated metadata.
 if(t>=a.at&&a.s.soundSeq>lastAudio){
  for(const [id,kind,n,bodyId,flat] of a.s.sounds||[])if(id>lastAudio&&a.audioFresh)game().sound(kind,n,bodyId,flat);
  lastAudio=Math.max(lastAudio,a.s.soundSeq);
 }
 const sample=b&&t>a.at?b:a,elapsed=Math.max(0,t-sample.at)/1000;
 const remaining=s.clockRunning&&available()?Math.max(0,s.clock-Math.min(1.15,elapsed)):s.clock;
 game().setClock(remaining,s.clockRunning&&available(),s.clockWaiting&&available());
 // Keep UI status correct when a host goes offline and heartbeats stop.
 if(ts-lastDiagnostic>=250){lastDiagnostic=ts;syncUi();}
 void presence();flush(ts);
}
async function getMember(id){
 const v=(await get(rr(id))).val();if(!v||findSeat(v)<0)throw Error('無法進入房間');parse(v.state);return v;
}
function newPacket(phase,q,r,actorId,n){
 // Keep the full recovery checkpoint. Round fractional wire values to five
 // decimal places only; integers, rules, and the authoritative physics are untouched.
 const payload=JSON.stringify({...q,release:526},(k,v)=>typeof v==='number'&&!Number.isInteger(v)&&Math.abs(v)<1e7?Math.round(v*1e5)/1e5:v);
 return {seq:n,round:r,actor:actorId,phase,payload,sent:serverTimestamp()};
}
async function publish(p){
 if(!room||writing||!online||recovering||conflict)return;
 const id=room,start=now(),attempt={n:p.seq,payload:p.payload,at:start,direct:true};writing=attempt;
 stats.writes++;stats.payloadCharsSent+=p.payload.length;
 try{
  await set(rr(id,'/state'),p);
  if(room!==id||writing!==attempt)return;
  if(!conflict){seq=p.seq;packet={...p,sent:Date.now()+offset};}
  const ms=Math.round(now()-start);stats.writeMs+=ms;stats.maxWriteMs=Math.max(stats.maxWriteMs,ms);
  if(ms>1000)record('slow-write',{ms});
 }catch(e){
  if(room===id&&writing===attempt){stats.writeErrors++;record('write-error',{code:String(e?.code||e?.name||'error').slice(0,40)});rejectedWrite=attempt;recovering=true;}
 }finally{
  if(room===id&&writing===attempt){
   writing=null;if(recovering===true)void recover();
   if(pendingLeave){pendingLeave=false;void leave();}else if(pendingRestart&&!recovering&&!conflict){pendingRestart=false;restart();}
   syncUi();
  }
 }
}
async function transact(p,expected=seq){
 if(!room||writing||!online||recovering||conflict)return false;
 const id=room;writing={n:p.seq,at:now(),direct:false};try{
  const r=await runTransaction(rr(id,'/state'),old=>old?.seq===expected?p:undefined,{applyLocally:false});
  if(room!==id)return false;
  if(!r.committed){conflict=true;status('房主狀態衝突，請關閉其他分頁並重新整理。');return false;}
  if(seq<p.seq){packet=r.snapshot.val();seq=p.seq;}
  return true;
 }catch(e){if(room===id){recovering=true;err(e);}return false;}
 finally{if(room===id){writing=null;if(recovering===true)void recover();if(pendingLeave){pendingLeave=false;void leave();}else if(pendingRestart&&!recovering){pendingRestart=false;restart();}ui();}}
}
async function createRoom(){
 if($('netCreate').disabled)return;busy=true;ui();status('正在建立房間…');
 try{
  let id;
  for(let i=0;i<6;i++){
   id=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,'0');
   try{await set(rr(id),{host:uid,seats:{0:uid},created:serverTimestamp(),state:newPacket('lobby',emptyEnvelope(),1,-1,0)});break;}
   catch(e){if(!/permission.denied/i.test(e.code||e.message)||i===5)throw e;id=null;}
  }
  if(!id)throw Error('房間代碼暫時無法取得');
  const v=await getMember(id);mount(id,v);
 }catch(e){err(e)}finally{busy=false;ui();}
}
async function joinRoom(){
 if($('netJoin').disabled)return;
 const id=$('netCode').value.trim();if(!validCode(id)){status('請輸入六位數房間代碼');return;}
 if(Date.now()-joinAt<1800)return;joinAt=Date.now();busy=true;ui();status('正在加入房間…');
 try{
  let v=null;try{v=await getMember(id)}catch(e){if(e.code==='RELEASE_MISMATCH')throw e;}
  if(!v){
   for(let i=1;i<=3;i++){
    try{await set(rr(id,'/seats/'+i),uid);v=await getMember(id);break;}
    catch(e){if(e.code==='RELEASE_MISMATCH'){try{await set(rr(id,'/seats/'+i),null)}catch{}throw e;}if(!online)throw e;}
   }
  }
  if(!v)throw Error('找不到等待中的房間，或人數已滿。');
  mount(id,v);
 }catch(e){err(e)}finally{busy=false;ui();}
}
async function startRoom(){
 if($('netStart').disabled)return;
 starting=true;ui();status('正在鎖定座位…');
 const q={...emptyEnvelope(),goal:lastGoal};
 if(await transact(newPacket('starting',q,round,-1,seq+1))){await finishStart();}
 else{starting=false;ui();}
}
let finishing=false;
async function finishStart(){
 if(finishing||!host()||!online||writing||recovering||conflict||packet?.phase!=='starting')return;
 finishing=true;starting=true;ui();
 try{
  const v=await getMember(room);data=v;packet=v.state;seq=packet.seq;const q=parse(packet);
  roster=slots(v);if(roster.length<2||!avatarReady(v))throw Error('玩家頭像尚未就緒');
  acks={};generation=q.gen+1;round=packet.round+1;
  entered=true;game().enter(roster.length,q.goal,null,roster.map(i=>avatarAt(v,i)));const s=game().export();wireTurn=s.turnSerial;lastTurn=turnKey(s);lastSignature='';lastSend=now();
  const out={roster,acks,gen:generation,goal:q.goal,game:s};
  if(!await transact(newPacket(s.phase,out,round,roster[s.player],seq+1)))throw Error('開局尚未確認，請重新整理');void presence(true);
 }catch(e){err(e);if(entered){entered=false;game().exit();game().lobby();}recovering=true;}
 finally{finishing=false;starting=false;ui();}
}
function command(kind,args){
 if(host()||!available()||(kind==='rescue'?!canRescue(args.i):!canAct()))return;
 const c={kind,args,round};
 if(kind==='aim'&&args.target==='bird'){if(queue.length<16)queue.push(c);}else if(kind==='aim'){previewUntil=0;preview={x:args.x,a:args.a};if(queue.at(-1)?.kind==='aim'&&queue.at(-1).args.target!=='bird')queue[queue.length-1]=c;else queue.push(c);}
 else if(kind==='paw'&&args.repeat&&queue.at(-1)?.kind==='paw'&&queue.at(-1).args.id===args.id){queue[queue.length-1]=c;}
 else{if(kind==='drop'){previewUntil=0;preview={x:args.x,a:args.a};if(queue.at(-1)?.kind==='aim'&&queue.at(-1).args.target!=='bird')queue.pop();}if(queue.length<16)queue.push(c);}
 if(kind==='drop'||kind==='rescue')game().ui();
 void flush(now());
}
async function flush(ts){
 if(host()||!available()||sendBusy||inFlight||!queue.length||ts-lastInput<85)return;
 const c=queue.shift();if(c.round!==round)return;
 const id=room,n=c.n??++counter,wire={round:c.round,n,kind:c.kind,args:JSON.stringify(c.args)};
 inFlight={...c,n,at:now()};const attempt=inFlight;sendTicket=attempt;sendBusy=true;lastInput=ts;stats.commands++;
 try{await set(rr(id,'/input/'+seat),wire)}
 catch(e){if(room===id&&inFlight===attempt){
  stats.commandErrors++;record('input-error',{kind:c.kind,code:String(e?.code||e?.name||'error').slice(0,40)});
  lastInputError={permission:/permission.denied/i.test(e?.code||e?.message||'')};recovering=true;
 }}
 finally{if(room===id&&sendTicket===attempt){sendTicket=null;sendBusy=false;if(recovering===true&&online)void recover();syncUi();}}
}
function updateEpoch(s){
 const k=turnKey(s);if(lastTurn&&k!==lastTurn){round++;acks={};}lastTurn=k;
}
function processInputs(){
 const state=game().state(),activeSeat=roster[state.player];
 const candidates=state.phase==='over'?roster.filter(i=>i!==0):[activeSeat];
 for(const i of candidates){
  if(i===0||i===undefined)continue;
  const c=data?.input?.[i];if(!c||c.round!==round||!Number.isSafeInteger(c.n)||c.n<1||c.n<=(acks[i]||0))continue;
  let a;try{a=JSON.parse(c.args)}catch{a=null}
  // Acknowledge invalid/outdated body ids as well; they must not block later commands.
  acks[i]=c.n;
  if(a&&typeof a==='object'&&!Array.isArray(a)&&((state.phase==='over'&&c.kind==='rescue'&&a.i===roster.indexOf(i))||(state.phase!=='over'&&state.phase!=='won'&&c.kind!=='rescue'&&i===activeSeat)))game().execute(c.kind,a);
  return true;
 }
 return false;
}
function frame(ts){
 if(!host())return;
 diagnosticFrame(ts);const blocked=waitReason();
 if(blocked){noteWait(blocked);syncUi();return;}
 void presence();
 updateEpoch(game().state());
 // Accepted commands are not held behind the previous snapshot's network ACK.
 const changed=processInputs();if(changed)updateEpoch(game().state());
 if(writing||ts-lastSend<(changed?0:100))return;
 const s=game().export();
 // 10 Hz while moving, keep-alive every 2 s while inactive. Round 4.2 interpolation retained.
 const sig=JSON.stringify([s.phase,s.player,s.turnSerial,s.stageIndex,s.challengeKind,s.stageQualified,s.turnConsumed,Math.ceil(s.clock),s.clockRunning,s.clockWaiting,s.aim,s.angle,s.score,s.goalHeight,s.goalCount,s.goalProgress,s.guardActive,s.placingReward,s.lives,s.rewards,s.rows.map(r=>[r[0],Math.round(r[2]*5),Math.round(r[3]*5),Math.round(r[4]*333)]),Math.round(s.camera*8),s.bonds,s.links,s.gravel.map(r=>[r[0],Math.round(r[1]*4),Math.round(r[2]*4),Math.round(r[3]*50)]),s.soundSeq,s.bird?.serial,s.bird?.mode,s.bird?.age,acks]);
 if(!changed&&s.phase!=='fall'&&s.phase!=='resolve'&&sig===lastSignature&&ts-lastSend<2000)return;
 lastSignature=sig;lastSend=ts;
 void publish(newPacket(s.phase,{roster,acks,gen:generation,goal:s.selectedGoal,game:s},round,['over','won'].includes(s.phase)?-1:roster[s.player],seq+1));
}
function restart(){
 if(!host()||!available())return;
 if(writing){pendingRestart=true;return;}
 game().reset();round++;generation++;acks={};lastTurn='';lastSignature='';lastSend=0;frame(now());
}
async function recover(){
 if(!room||!online||!recovering||recovering==='reading'||writing||conflict)return;
 const id=room;recovering='reading';try{
  let v=await getMember(id);if(room!==id||!online){if(room===id)recovering=true;return;}
  if(v.state.seq<seq&&data?.state?.seq>=v.state.seq)v=data;
  data=v;const p=v.state,q=parse(p);
  if(host()&&rejectedWrite&&p.seq>=rejectedWrite.n&&p.payload!==rejectedWrite.payload){conflict=true;recovering=false;record('host-conflict');status('房主狀態衝突，請關閉其他分頁並重新整理。');return;}
  rejectedWrite=null;
  // A reconnect that crossed a turn must not resurrect the previous pending-piece preview.
  if(!host()&&(round!==p.round||generation!==q.gen||wireTurn!==(q.game?.turnSerial??-1))){clearInputs();counter=Math.max(q.acks[seat]||0,data.input?.[seat]?.round===p.round?data.input[seat].n:0);}
  packet=p;seq=p.seq;round=p.round;generation=q.gen;roster=q.roster;acks=q.acks;wireTurn=q.game?.turnSerial??-1;
  recovering=false;
  if(!host()){
   acknowledge();
   if(inFlight){
    const c=inFlight,committed=v.input?.[seat];
    if(c.round!==round||!(packet.actor===seat||packet.phase==='over')){inFlight=null;preview=null;queue=[];}
    else if(committed?.round!==round||committed?.n!==c.n){
     inFlight=null;
     if(lastInputError&&!lastInputError.permission&&(c.retries||0)<2)queue.unshift({...c,retries:(c.retries||0)+1});
     else{preview=null;queue=[];record('input-unconfirmed',{kind:c.kind});}
    }else c.checkAt=now();
   }
   lastInputError=null;
  }
  if(host()&&q.game){if(!entered)enter(q);else game().load(q.game);lastTurn=turnKey(q.game);lastSignature='';lastSend=now();}
  else if(!host()&&q.game){frames=[];lastPaint=null;painted=q.game;frames.push({s:q.game,at:now()});if(!entered)enter(q);}
  if(p.phase==='starting'&&host())void finishStart();record('recovered');void presence(true);
 }catch(e){if(room===id){recovering=true;err(e);}}finally{ui();}
}
function detach(){
 const was=entered;forget();resetSession();if(was)game().exit();else game().panel();ui();
}
async function leave(){
 if(!room){game().panel();return;}
 if(busy)return;if(writing){pendingLeave=true;return;}
 const id=room,localSeat=seat,wasLobby=packet?.phase==='lobby';
 busy=true;ui();
 try{
  if(online&&entered){try{await set(rr(id,'/presence/'+localSeat),{at:serverTimestamp(),ready:false,visible:false,turn:-1,gen:generation})}catch{}}
 if(online&&wasLobby){if(host())await set(rr(id),null);else{await set(rr(id,'/avatars/'+localSeat),null);await set(rr(id,'/seats/'+localSeat),null);}}
 }catch{}
 finally{if(room===id)detach();busy=false;ui();}
}
async function restore(){
 if(!uid||!online||busy||room)return;
 const s=saved();if(!s||s.uid!==uid||!validCode(s.id))return;
 busy=true;ui();try{const v=await getMember(s.id);mount(s.id,v);status('已恢復原房間');}
 catch(e){if(online){forget();status('原房間無法恢復，請重新加入。');}}
 finally{busy=false;ui();}
}
function open(){if(!room)status(online?'建立房間或輸入代碼加入':'等待網路連線…');ui();}
function stopNudge(id){
 queue=queue.filter(c=>!(c.kind==='paw'&&c.args.id===id&&c.args.repeat));
}
globalThis.NekoOnline={stopNudge,host,available,canAct,canRescue,command,render,frame,restart,leave,open,myTurn,clockReady,canSkip,presence,diagnostics,wakeEvent};
if(new URLSearchParams(location.search).get('netdebug')==='1'){
 const box=document.createElement('button');box.type='button';box.textContent='連線紀錄';
 box.style.cssText='position:fixed;right:7px;top:7px;z-index:9999;font:12px sans-serif;padding:5px 9px;color:#fff;background:#3f665f;border:0;border-radius:5px;opacity:.86';
 box.onclick=()=>{
  const report=diagnostics();
  if(!report){box.textContent='尚無連線紀錄';setTimeout(()=>box.textContent='連線紀錄',2000);return;}
  const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='neko-518-network-player-'+report.seat+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
 };
 document.body.append(box);
}
document.addEventListener('visibilitychange',()=>{if(entered)record('visibility',{hidden:document.hidden});void presence(true);});
window.addEventListener('pagehide',archiveDiagnostics);
$('netCreate').onclick=createRoom;$('netJoin').onclick=joinRoom;$('netStart').onclick=startRoom;$('netLeave').onclick=leave;
$('netCode').oninput=e=>{e.target.value=e.target.value.replace(/\D/g,'').slice(0,6)};
$('avatarCancel').onclick=()=>{avatarPicking=false;ui();};
$('close').addEventListener('click',()=>{if(room&&!entered)void leave()},true);
setInterval(()=>{
 if(online&&!room)void restore();if(online&&recovering===true)void recover();
 if(entered){
  const reason=waitReason();if(reason)noteWait(reason);else if(!game().state().clockWaiting)noteWait('');
  syncUi();void presence();
  if(!host()){
   if(inFlight?.at&&now()-(inFlight.checkAt||inFlight.at)>3000&&!sendBusy&&!recovering&&online){record('ack-timeout',{kind:inFlight.kind});recovering=true;void recover();}
   void flush(now());
  }
 }else if(room)ensureAvatar();
 if(host()&&packet?.phase==='starting'&&!finishing&&!writing)void finishStart();
},1000);
try{
 const [appM,authM,dbM]=await Promise.all([
  import('https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js'),
  import('https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js'),
  import('https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js')]);
 const app=appM.initializeApp(firebaseConfig);auth=authM.getAuth(app);db=dbM.getDatabase(app);
 ({ref,set,get,onValue,serverTimestamp,runTransaction,onDisconnect}=dbM);
 onValue(ref(db,'.info/connected'),s=>{const was=online;online=s.val()===true;if(!online){disconnectHook=null;presenceSig='';}if(!online&&room&&!conflict){recovering=true;noteWait('offline');}if(online){if(!was&&recovering===true)void recover();void restore();void presence(true);}if(!room)status(online?'建立房間或輸入代碼加入':'等待網路連線…');ui();});
 onValue(ref(db,'.info/serverTimeOffset'),s=>{offset=s.val()||0});
 await authM.setPersistence(auth,authM.browserLocalPersistence);await auth.authStateReady();uid=(auth.currentUser||(await authM.signInAnonymously(auth)).user).uid;ui();void restore();
}catch(e){status('連線服務尚未就緒，可返回單機模式。');console.warn(e);}
