import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {getAuth,signInAnonymously,setPersistence,browserLocalPersistence} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {getDatabase,ref,set,get,onValue,serverTimestamp,runTransaction} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js';
import {firebaseConfig} from './config.js?v=421';
const app=initializeApp(firebaseConfig),db=getDatabase(app),auth=getAuth(app),$=id=>document.getElementById(id);
const {World,ViewBuffer,parse,norm}=NekoWorld,{clamp,pieces}=NekoShapes;
const prefix='r421/rooms/',key='neko-r421-room',codeValid=s=>/^[a-f0-9]{32}$/.test(s||'');
const codeFromURL=new URL(location.href).searchParams.get('room');
let uid='',room='',data=null,packet=null,unsub=null,online=false,offset=0,lobbyBusy=false,restorePending=null;
let world=null,buffer=new ViewBuffer(),received=0,receivedAt=0,delay=0,seq=-1,write=null,lastSend=0,lastFingerprint='',recovering=false,conflict=false,painted=null;
let audioContext=null,toolMode=null,toolPending=null;
let visual=null,guestPreview=null,guestDirty=false,guestWrite=null,guestDrop=false,guestDropAt=0,counter=0,lastGuestSend=0,heardImpact=0,started=false,muted=false,soundReady=false,clips=new Map(),lastFrame=0;
const rr=(id=room,suffix='')=>ref(db,prefix+id+suffix);
const host=()=>!!data&&data.host===uid;
const member=v=>v&&(v.host===uid||v.guest===uid);
const fresh=()=>Date.now()+offset-(packet?.sent||0)<7500;
const ready=()=>!!(room&&data&&packet&&visual&&online&&data.guest&&!recovering&&!conflict&&(host()||fresh()));
const canControl=()=>ready()&&(host()?world?.phase==='aim'&&world?.turn===0&&packet.round===world.round&&packet.phase==='aim'&&packet.turn===0:packet.phase==='aim'&&packet.turn===1&&painted?.round===packet.round&&painted?.phase==='aim'&&!guestDrop);
function status(s){$('status').textContent=s}
function fail(e){status('操作未完成 · '+(e?.message||e))}
function remember(id){try{localStorage.setItem(key,JSON.stringify({id,uid}))}catch{status('瀏覽器無法保存房間，請保留連結')}}
function forget(){try{localStorage.removeItem(key)}catch{}}
function stored(){try{return JSON.parse(localStorage.getItem(key))}catch{return null}}
function controls(){
 $('lobby').hidden=!!room;$('roomPanel').hidden=!room;
 $('create').disabled=!uid||!online||lobbyBusy||!!room||!!restorePending;
 $('join').disabled=$('create').disabled;
 $('leave').disabled=lobbyBusy||!!write||!!guestWrite;
 $('copy').disabled=!room;
 const allowed=canControl();for(const k of ['left','right','ccw','cw','drop'])$(k).disabled=!allowed;
 $('restart').hidden=!host();$('tools').hidden=!room;$('stress').hidden=!host();for(const k of ['nudgeL','nudgeR','ice','blast'])$(k).disabled=!allowed||!visual?.b.length;for(const k of ['seed10','seed20','seed30','collapse'])$(k).disabled=!host()||!ready()||!!write;$('restart').disabled=!online||!!write||recovering||conflict;
 if(!allowed&&toolMode){toolMode=null;for(const k of ['nudgeL','nudgeR','ice','blast'])$(k).style.outline='';}
 if(!room)return;
 const s=host()?world?.snap():visual;
 if(!s){$('role').textContent='正在恢復房間…';return}
 const mine=(host()?s.turn===0:s.turn===1);
 $('role').textContent=(host()?'房主 A':'玩家 B')+' · '+(!data.guest?'等待第二人':s.phase==='over'?'本局結束':mine?'你的回合':'觀看對方');
 $('score').textContent=s.b.length+' 件 · 救援 '+s.rescues;
 $('notice').textContent=conflict?'房主狀態有衝突，請關閉其他房主分頁後重新整理。':!data.guest?'請將房間連結傳給手機。':!online?'網路暫時中斷，已保留房間。':recovering?'正在讀取伺服器最新狀態…':!host()&&!fresh()?'房主尚未回應，請保留房間並等房主回來。':s.phase==='over'?s.reason:s.phase==='fall'?(s.contacted?(s.stable>0?'確認平衡 '+s.stable.toFixed(1)+' / 1.5 秒':'等待積木穩定…'):'積木落下中…'):guestDrop?'正在等待放下確認…':mine?'選好位置與角度，再放下。':'對方正在選擇位置，請觀戰。';
 $('metrics').textContent='同步序號 '+seq+' · 收到 '+received+' 次 · 最新封包時間差估計 '+Math.round(delay)+' ms · '+(host()?'本機物理':'遠端補幀');
}
function makePacket(w,n){
 const s=w.snap();
 return {seq:n,turn:s.turn,round:s.round,phase:s.phase,ack:s.ack,payload:JSON.stringify(s),sent:serverTimestamp()};
}
function resetGuest(){
 guestPreview=null;guestDirty=false;toolPending=null;guestDrop=false;guestDropAt=0;counter=0;
}
function mount(id,v){
 if(unsub)unsub();room=id;remember(id);data=null;packet=null;world=null;buffer=new ViewBuffer();visual=null;painted=null;seq=-1;received=0;started=false;lastSend=0;lastFingerprint='';recovering=false;conflict=false;resetGuest();$('cover').hidden=false;$('loadingText').textContent='正在讀取積木塔…';$('codeDisplay').textContent=id;
 if(v)receive(v);
 const thisRoom=id;unsub=onValue(rr(id),snap=>{if(room===thisRoom)receive(snap.val())},e=>{if(room===thisRoom){recovering=true;fail(e);controls()}});
 controls();
}
function receive(v){
 if(!member(v)||!v.state){fail(Error('房間不存在或身分不符'));return}
 const p=v.state;let s;
 try{s=parse(p)}catch(e){fail(e);return}
 data=v;
 if(p.seq<seq)return;
 if(p.seq===seq){controls();return}
 const old=packet;
 if(host()&&world&&!recovering&&p.seq!==write?.seq&&p.seq>seq){conflict=true;status('偵測到其他房主分頁正在寫入。')}
 packet=p;seq=p.seq;received++;receivedAt=performance.now();delay=Date.now()+offset-p.sent;
 if(!started){heardImpact=s.impact;started=true;visual=s;}
 else if(!host()&&s.impact>heardImpact){heardImpact=s.impact;if(Date.now()+offset-p.sent<1500)playImpact(s.hitKind);}
 if(host()){
  if(!world){world=new World(s);lastFingerprint=JSON.stringify(s);lastSend=performance.now();}
  visual=world.snap();
 }else{
  if(!old||p.round!==old.round||p.phase!=='aim'||p.turn!==1)resetGuest();
  if(toolPending&&p.ack>=toolPending.n){toolPending=null;guestDrop=false;}
  if(p.phase==='aim'&&p.turn===1){
   counter=Math.max(counter,p.ack,data.input?.round===p.round?data.input.n:0);
   if(!guestPreview||guestPreview.round!==p.round){
    const queued=data.input?.round===p.round&&data.input.n>p.ack?data.input:null;
    guestPreview={x:queued?.x??s.aim,a:queued?.a??s.angle,round:p.round};
   }else if(!guestDirty&&!guestWrite&&!guestDrop&&p.ack>=counter){
    guestPreview={x:s.aim,a:s.angle,round:p.round};
   }
   if(data.input?.round===p.round&&data.input.action!=='aim'&&data.input.n>p.ack){guestDrop=true;guestDropAt=performance.now();if(data.input.action!=='drop')toolPending={action:data.input.action,target:data.input.target,n:data.input.n};}
  }
  buffer.push(s,receivedAt);
 }
 controls();
}
async function getMember(id){
 const s=await get(rr(id));const v=s.val();if(!member(v))throw Error('房間不存在或身分不符');parse(v.state);return v;
}
async function createRoom(){
 if($('create').disabled)return;
 lobbyBusy=true;controls();try{
  const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
  await set(rr(id),{host:uid,state:makePacket(new World(),0)});
  mount(id,await getMember(id));status('房間已建立');
 }catch(e){fail(e)}finally{lobbyBusy=false;controls()}
}
async function joinRoom(){
 if($('join').disabled)return;
 const id=$('code').value.trim().toLowerCase();if(!codeValid(id)){status('請輸入完整32位房間代碼');return}
 lobbyBusy=true;controls();try{
  let v;
  try{v=await getMember(id)}catch(e){
   if(!online)throw e;
   await set(rr(id,'/guest'),uid);v=await getMember(id);
  }
  mount(id,v);status('已加入房間');
 }catch(e){status('無法加入：房間可能不存在、已滿或規則尚未發布。'+(e.code?'（'+e.code+'）':''))}finally{lobbyBusy=false;controls()}
}
async function restore(){
 if(!restorePending||!uid||!online||lobbyBusy||room)return;
 lobbyBusy=true;const rec=restorePending;controls();status('正在恢復上次房間…');
 try{
  const v=await getMember(rec.id);
  restorePending=null;mount(rec.id,v);status('已恢復原房間');
 }catch(e){
  if(online&&/permission.denied|房間不存在|版本不符/i.test(e.message)){restorePending=null;forget();$('code').value=rec.id;status('原房間無法存取，請重新加入或建立新房間。')}
  else {status('暫時無法恢復，將在連線後再試');}
 }finally{lobbyBusy=false;controls()}
}
async function recoverHost(){
 if(!room||!online||!host()||!recovering||write||conflict)return;
 const id=room;recovering='reading';try{
  const v=await getMember(id);if(id!==room||!online){if(id===room)recovering=true;return}
  data=v;packet=v.state;seq=packet.seq;let s=parse(packet);world=new World(s);visual=s;heardImpact=s.impact;lastFingerprint=JSON.stringify(s);lastSend=performance.now();recovering=false;status('連線已恢復');
 }catch(e){if(id===room){recovering=true;fail(e)}}finally{controls()}
}
onValue(ref(db,'.info/connected'),s=>{
 const was=online;online=s.val()===true;
 status(online?'伺服器已連線':'伺服器未連線，等待恢復');
 if(!online&&room&&host()&&!conflict)recovering=true;
 if(online){if(!was&&recovering===true)recoverHost();restore()}
 controls();
});
onValue(ref(db,'.info/serverTimeOffset'),s=>{offset=s.val()||0});
try{
 await setPersistence(auth,browserLocalPersistence);await auth.authStateReady();uid=(auth.currentUser||(await signInAnonymously(auth)).user).uid;
 const saved=stored();if(codeValid(codeFromURL)&&codeFromURL!==saved?.id){$('code').value=codeFromURL;status('請點加入房間');}
 else if(saved?.uid===uid&&codeValid(saved.id)){restorePending=saved;$('code').value=saved.id;restore()}
 else if(codeValid(codeFromURL)||codeValid(saved?.id)){$('code').value=codeFromURL||saved.id;status('請重新加入房間')}
 controls();
}catch(e){fail(e)}
$('create').onclick=createRoom;$('join').onclick=joinRoom;
$('copy').onclick=async()=>{
 const u=new URL(location.href);u.search='?v=421&room='+room;
 try{await navigator.clipboard.writeText(u.href);status('已複製房間連結，請傳給另一台裝置。')}
 catch{status('複製失敗，請手動複製房間代碼。');const sel=window.getSelection(),range=document.createRange();range.selectNodeContents($('codeDisplay'));sel.removeAllRanges();sel.addRange(range)}
};
$('leave').onclick=()=>{
 if(write||guestWrite)return;if(unsub)unsub();unsub=null;forget();room='';restorePending=null;data=packet=world=visual=painted=null;seq=-1;received=0;started=false;recovering=conflict=false;resetGuest();buffer=new ViewBuffer();$('cover').hidden=false;$('loadingText').textContent='加入房間後開始堆疊';$('code').value='';$('notice').textContent='等待加入房間';$('metrics').textContent='等待同步';status(online?'伺服器已連線':'等待連線');history.replaceState(null,'',location.pathname+'?v=421');controls();
};
async function publish(now,force=false){
 if(!host()||!online||!world||write||recovering||conflict||document.hidden)return;
 if(!force&&now-lastSend<100)return;
 const w=world.snap(),fingerprint=JSON.stringify(w);
 // Send at 10 Hz in motion, 2-second heartbeat while idle. Never queue frames.
 if(!force&&world.phase!=='fall'&&now-lastSend<2000){
   if(fingerprint===lastFingerprint)return;
   const last=packet?parse(packet):null;
   if(last&&w.phase===last.phase&&w.round===last.round&&w.ack===last.ack&&w.b.length===last.b.length&&Math.abs(w.camera-last.camera)<.12&&w.b.every((b,i)=>Math.hypot(b[2]-last.b[i][2],b[3]-last.b[i][3])<.20&&Math.abs(norm(b[4]-last.b[i][4]))<.003))return;
 }
 const expected=seq,id=room,n=expected+1,p={seq:n,turn:w.turn,round:w.round,phase:w.phase,ack:w.ack,payload:fingerprint,sent:serverTimestamp()};
 write={seq:n};lastSend=now;
 try{
  const result=await runTransaction(rr(id,'/state'),old=>old?.seq===expected?p:undefined,{applyLocally:false});
  if(room===id){
   if(!result.committed){conflict=true;status('房主寫入衝突，請重新整理。')}
   else {lastFingerprint=fingerprint;if(seq<n){packet=result.snapshot.val();seq=n;} }
  }
 }catch(e){if(room===id){recovering=true;fail(e)}}
 finally{write=null;if(recovering===true)recoverHost();controls()}
}
function localInput(x,a,action){
 if(!canControl())return;
 x=clamp(x,50,370);a=norm(a);
 if(host()){
  if(world.input({round:world.round,n:world.ack+1,x,a,action})){visual=world.snap();if(action==='drop')publish(performance.now(),true)}
 }else{
  guestPreview={x,a,round:packet.round};guestDirty=true;
  if(action==='drop'){guestDrop=true;guestDropAt=performance.now();flushGuest(performance.now(),true)}
 }controls()
}
async function flushGuest(now,force=false){
 if(!room||host()||!online||!fresh()||!guestDirty||guestWrite||!guestPreview||packet?.turn!==1||packet.phase!=='aim'||guestPreview.round!==packet.round||(!force&&now-lastGuestSend<100))return;
 const id=room,c={round:packet.round,n:Math.max(counter,packet.ack,data.input?.round===packet.round?data.input.n:0)+1,action:toolPending?.action||(guestDrop?'drop':'aim'),target:toolPending?.target||0,x:guestPreview.x,a:guestPreview.a};
 counter=c.n;if(toolPending)toolPending.n=c.n;guestDirty=false;guestWrite=c;lastGuestSend=now;
 try{await set(rr(id,'/input'),c);}
 catch(e){if(room===id&&packet.round===c.round&&packet.phase==='aim'){if(c.action!=='aim'){guestDrop=false;guestDropAt=0;toolPending=null}fail(e)}}
 finally{guestWrite=null;controls()}
}
function target(){return host()?{x:world?.aim??210,a:world?.angle??0}:guestPreview||{x:visual?.aim??210,a:visual?.angle??0}}
function shift(dx,da){const t=target();localInput(t.x+dx,t.a+da,'aim')}
function unlockSound(){
 if(!audioContext){
  try{audioContext=new (window.AudioContext||window.webkitAudioContext)();
   for(const name of ['impact.wav',...pieces.filter(p=>p.voice).map(p=>'landing-'+p.voice+'.wav')]){
    fetch('./assets/'+name).then(r=>r.arrayBuffer()).then(b=>audioContext.decodeAudioData(b)).then(b=>clips.set(name,b)).catch(()=>{});
   }
  }catch{}
 }
 if(audioContext)audioContext.resume().catch(()=>{});soundReady=true;
}
function playImpact(k){
 if(muted||!soundReady||!audioContext)return;const p=pieces[k],name=p.voice?'landing-'+p.voice+'.wav':'impact.wav',clip=clips.get(name);
 if(!clip)return;
 try{const source=audioContext.createBufferSource(),gain=audioContext.createGain();source.buffer=clip;gain.gain.value=p.voice ? .32 : .65;source.connect(gain).connect(audioContext.destination);source.start();}catch{}
}
$('sound').onclick=()=>{unlockSound();muted=!muted;$('sound').textContent=muted?'音效 關':'音效 開';$('sound').setAttribute('aria-pressed',String(muted))};
document.addEventListener('pointerdown',unlockSound,{once:true});
for(const [id,dx,da] of [['left',-5,0],['right',5,0],['ccw',0,-Math.PI/36],['cw',0,Math.PI/36]]){
 const btn=$(id);let timer=0,repeat=0,lastPointer=-Infinity;const stop=()=>{clearTimeout(timer);clearInterval(repeat);timer=repeat=0};
 btn.addEventListener('pointerdown',e=>{if(!canControl())return;lastPointer=performance.now();e.preventDefault();btn.setPointerCapture(e.pointerId);stop();shift(dx,da);timer=setTimeout(()=>{repeat=setInterval(()=>shift(dx,da),75)},220)});
 for(const ev of ['pointerup','pointercancel','lostpointercapture'])btn.addEventListener(ev,stop);
 btn.addEventListener('click',e=>{if(e.detail===0&&performance.now()-lastPointer>500)shift(dx,da)});
 window.addEventListener('blur',stop);
}
$('drop').onclick=()=>{const t=target();localInput(t.x,t.a,'drop')};
let dragging=null;
$('game').addEventListener('pointerdown',e=>{if(!canControl())return;const rect=$('game').getBoundingClientRect(),x=(e.clientX-rect.left)/rect.width*420,y=(e.clientY-rect.top)/rect.height*520;const s=host()?world.snap():painted,t=target();if(toolMode){const wy=y+s.camera;const hit=s.b.slice().reverse().find(b=>{const q=NekoShapes.pieceBody(pieces[b[1]],b[2],b[3],b[4]);return x>=q.minX&&x<=q.maxX&&wy>=q.minY&&wy<=q.maxY;});if(hit){const action=toolMode;toolMode=null;for(const k of ['nudgeL','nudgeR','ice','blast'])$(k).style.outline='';if(host()){world.input({round:world.round,n:world.ack+1,x:t.x,a:t.a,action,target:hit[0]});visual=world.snap();publish(performance.now(),true);}else{toolPending={action,target:hit[0],n:Infinity};guestPreview={...t,round:packet.round};guestDirty=true;guestDrop=true;guestDropAt=performance.now();flushGuest(performance.now(),true);}controls();}return;}if(Math.abs(x-t.x)>62||Math.abs(y-(s.spawn-s.camera))>55)return;e.preventDefault();dragging=e.pointerId;$('game').setPointerCapture(e.pointerId)});
$('game').addEventListener('pointermove',e=>{if(dragging!==e.pointerId||!canControl())return;const rect=$('game').getBoundingClientRect();localInput((e.clientX-rect.left)/rect.width*420,target().a,'aim')});
for(const k of ['pointerup','pointercancel','lostpointercapture'])$('game').addEventListener(k,()=>dragging=null);
for(const k of ['nudgeL','nudgeR','ice','blast'])$(k).onclick=()=>{if(!canControl())return;toolMode=toolMode===k?null:k;for(const j of ['nudgeL','nudgeR','ice','blast'])$(j).style.outline=toolMode===j?'3px solid #e76b9a':'';};
function replaceWorld(w){w.impact=world.impact;world=w;visual=world.snap();publish(performance.now(),true);controls();}
$('restart').onclick=()=>{if(!host()||write||!online||recovering||conflict)return;replaceWorld(new World(null,world.round+1));};
for(const n of [10,20,30])$('seed'+n).onclick=()=>{if(host()&&ready()&&!write)replaceWorld(world.seed(n));};
$('collapse').onclick=()=>{if(host()&&ready()&&!write){const b=world.bodies[1];if(b){NekoPhysics.kick(b,300,0);publish(performance.now(),true);}}};
window.addEventListener('keydown',e=>{if(e.target.tagName==='INPUT'||!canControl())return;
 if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown',' '].includes(e.key)){e.preventDefault();if(e.key===' '&&!e.repeat)$('drop').click();else if(e.key==='ArrowLeft')shift(-5,0);else if(e.key==='ArrowRight')shift(5,0);else if(e.key==='ArrowUp')shift(0,-Math.PI/36);else if(e.key==='ArrowDown')shift(0,Math.PI/36);}
});
let lastUI=0;
function frame(now){
 const dt=lastFrame?Math.min(.05,(now-lastFrame)/1000):0;lastFrame=now;
 if(room&&host()&&world){
  if(online&&!recovering&&!conflict&&!document.hidden){
   if(data.guest){
    const c=data.input;
    // Apply only the guest's current turn and de-duplicate its commands.
    if(world.turn===1&&c&&world.input(c)&&c.action!=='aim')publish(now,true);
    world.frame(dt);
    if(world.impact>heardImpact){heardImpact=world.impact;playImpact(world.hitKind)}
   }
   visual=world.snap();publish(now);
  }
 }else if(room&&visual){
  visual=buffer.sample(now)||visual;
  if(guestDrop&&guestDropAt&&now-guestDropAt>8500&&online&&!guestWrite&&packet?.phase==='aim'&&packet.round===guestPreview?.round){guestDrop=false;guestDropAt=0;toolPending=null;status('放下尚未確認，可再試一次。')}
  flushGuest(now);
 }
 if(visual){
  painted=visual;
  const local=!host()&&guestPreview&&packet?.turn===1&&packet.phase==='aim'&&painted.round===packet.round&&visual.phase==='aim'?guestPreview:null;
  NekoArt.render(visual,local,dt);
  if($('cover').hidden===false)$('cover').hidden=true;
 }
 if(now-lastUI>100){lastUI=now;controls()}
 requestAnimationFrame(frame);
}
setInterval(()=>{if(online&&restorePending)restore();if(online&&recovering===true)recoverHost()},2000);
document.addEventListener('visibilitychange',()=>{lastFrame=0;if(!document.hidden&&online&&recovering===true)recoverHost()});
requestAnimationFrame(frame);
