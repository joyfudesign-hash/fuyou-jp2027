'use strict';
(()=>{
const {W,FLOOR,clamp,pieces,pieceBody}=NekoShapes,{Body,step,near,joinGroup,kick}=NekoPhysics;
const params={gravity:750,friction:.85,bounce:.05,platform:235,rockSpeed:.5,rotDamping:.35,stableHold:1.5};
const norm=a=>Math.atan2(Math.sin(a),Math.cos(a));
function bag(){const r=pieces.map((_,i)=>i);for(let i=r.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[r[i],r[j]]=[r[j],r[i]];}return r}
class World{
 constructor(snapshot=null,round=1){
  this.base=new Body([[-117.5,-11],[117.5,-11],[117.5,12],[-117.5,12]],210,FLOOR+11,{static:true});
  this.bodies=[this.base];this.turn=0;this.round=round;this.ack=0;this.phase='aim';this.aim=210;this.angle=0;this.score=0;this.current=0;this.bag=bag();this.next=this.bag.pop();this.camera=this.goal=this.lead=this.trail=0;this.stable=0;this.contacted=false;this.impact=0;this.hitKind=0;this.age=10;this.rocking=false;this.timeScale=1;this.elapsed=0;this.acc=0;this.reason='';this.rescues=0;this.epoch=round;
  if(snapshot)this.restore(snapshot);
 }
 restore(s){
  for(const k of ['turn','round','ack','phase','aim','angle','score','current','next','camera','goal','lead','trail','stable','contacted','impact','hitKind','age','rocking','timeScale','elapsed','reason','rescues','epoch'])this[k]=s[k];
  this.bag=s.bag.slice();this.acc=0;
  this.bodies=[this.base,...s.b.map(([id,k,x,y,a,vx,vy,w,g])=>{const b=pieceBody(pieces[k],x,y,a);Object.assign(b,{id,k,vx,vy,w});return b;})];
  const groups=new Map();s.b.forEach((v,i)=>{if(v[8]){if(!groups.has(v[8]))groups.set(v[8],[]);groups.get(v[8]).push(this.bodies[i+1]);}});for(const bs of groups.values())if(bs.length>1)joinGroup(bs);
 }
 get dropBody(){return this.phase==='fall'?this.bodies.at(-1):null}
 highest(){let h=FLOOR;for(const b of this.bodies.slice(1))if((this.contacted||b!==this.dropBody)&&b.maxY<FLOOR+120)h=Math.min(h,b.minY);return h}
 spawn(){return Math.min(this.camera+115,this.highest()-78)}
 snap(){
  const s={};for(const k of ['turn','round','ack','phase','aim','angle','score','current','next','camera','goal','lead','trail','stable','contacted','impact','hitKind','age','rocking','timeScale','elapsed','reason','rescues','epoch'])s[k]=this[k];
  return {...s,bag:this.bag.slice(),top:this.highest(),spawn:this.spawn(),b:this.bodies.slice(1).map(b=>[b.id,b.k,b.x,b.y,b.angle,b.vx,b.vy,b.w,b.group?Math.min(...b.group.parts.map(p=>p.id)):0])};
 }
 input(c){
  if(this.phase!=='aim'||c.round!==this.round||c.n<=this.ack||!['aim','drop','nudgeL','nudgeR','ice','blast'].includes(c.action)||!Number.isFinite(c.x)||!Number.isFinite(c.a))return false;
  this.ack=c.n;
  if(!['aim','drop'].includes(c.action)){
   const b=this.bodies.find(b=>b.id===c.target);if(!b)return true;
   if(c.action==='ice'){const other=this.bodies.slice(1).filter(q=>q!==b&&!q.group&&!b.group&&near(b,q,.85)).sort((a,z)=>Math.hypot(a.x-b.x,a.y-b.y)-Math.hypot(z.x-b.x,z.y-b.y))[0];if(other)joinGroup([b,other]);}
   else if(c.action==='blast'){if(b.group)for(const q of b.group.parts)q.group=null;this.bodies=this.bodies.filter(q=>q!==b);}
   else kick(b,c.action==='nudgeL'?-55:55,0);
   return true;
  }
  this.aim=clamp(c.x,50,370);this.angle=norm(c.a);
  if(c.action==='drop'){
   if(this.bodies.length>100){this.phase='over';this.reason='已達本輪測試的100件上限';return true}
   const b=pieceBody(pieces[this.current],this.aim,this.spawn(),this.angle);
   b.id=this.round;b.k=this.current;this.bodies.push(b);
   this.phase='fall';this.stable=0;this.contacted=false;this.age=10;this.rocking=false;this.elapsed=0;
   this.goal=this.lead=this.trail=this.camera;
  }return true;
 }
 seed(count){
  const next=new World(null,this.round+count+1);next.turn=this.turn;next.impact=this.impact;next.rescues=this.rescues;
  const k=pieces.findIndex(p=>p.kind==='cake');let y=FLOOR;
  for(let i=0;i<count;i++){const b=pieceBody(pieces[k],210,0,0);b.y=y-b.maxY+.15;b.update();b.id=this.round+i+1;b.k=k;next.bodies.push(b);y=b.minY;}
  next.score=count;next.camera=next.goal=next.lead=next.trail=Math.min(0,next.highest()-205);return next;
 }
 rescue(){
  const gone=new Set(this.bodies.slice(1).filter(b=>b.minY>FLOOR+48||((b.maxX<0||b.minX>W)&&b.y>FLOOR)));for(const b of gone)if(b.group)for(const q of b.group.parts)q.group=null;
  this.bodies=this.bodies.filter(b=>!gone.has(b));this.rescues++;this.round++;this.ack=0;this.phase='aim';this.stable=0;this.contacted=false;this.rocking=false;this.reason='已救援，可繼續';this.score=this.bodies.length-1;this.goal=Math.min(0,this.highest()-205);
 }
 tick(dt){
  if(this.phase==='over')return;
  const cs=step(this.bodies,params,dt),bs=this.bodies.slice(1),support=new Set([this.base]);
  let changed=true;while(changed){changed=false;for(const c of cs){
   if(support.has(c.a)&&!support.has(c.b)){support.add(c.b);changed=true}
   if(support.has(c.b)&&!support.has(c.a)){support.add(c.a);changed=true}
  }}
  if(bs.some(b=>b.minY>FLOOR+48||((b.maxX<0||b.minX>W)&&b.y>FLOOR))){this.rescue();return;}
  const settled=bs.every(b=>Math.hypot(b.vx,b.vy)<12&&Math.abs(b.w)<.24),all=bs.every(b=>support.has(b));
  const drop=this.dropBody,touched=!!drop&&cs.some(c=>c.a===drop||c.b===drop);
  if(touched&&!this.contacted){this.contacted=true;this.impact=this.round;this.hitKind=drop.k;}
  const moving=bs.some(b=>support.has(b)&&(Math.abs(b.w)>.24||Math.abs(b.vx)>12));
  this.age=(touched||moving)?0:this.age+dt;
  const falling=bs.some(b=>!support.has(b)&&b.vy>65&&(b.minY>FLOOR-12||b.maxX<this.base.minX||b.minX>this.base.maxX));
  this.rocking=!settled&&!falling&&(this.contacted||this.phase==='aim')&&(this.age<.23||moving);
  if(this.phase==='fall'){
   this.elapsed+=dt;
   this.stable=settled&&all&&support.has(drop)?this.stable+dt:0;
   if(this.stable>=params.stableHold){
    this.score++;this.turn=1-this.turn;this.round++;this.ack=0;this.phase='aim';this.current=this.next;if(!this.bag.length)this.bag=bag();this.next=this.bag.pop();this.aim=210;this.angle=0;this.stable=0;this.rocking=false;
   }
  }
  if(settled&&all&&(this.phase==='aim'||(this.contacted&&support.has(drop)&&this.stable>=.08))){
   const target=Math.min(0,this.highest()-205);
   if(target===0||Math.abs(target-this.goal)>1.2)this.goal=target;
  }
 }
 frame(dt){
  if(this.phase==='over')return;this.timeScale+=( (this.rocking?params.rockSpeed:1)-this.timeScale)*Math.min(1,dt*8);
  this.acc+=dt*this.timeScale;while(this.acc>=1/120){this.tick(1/120);this.acc-=1/120;}
  if(this.phase==='over'||(this.phase==='fall'&&!this.contacted))return;
  if(this.camera===this.goal&&this.lead===this.camera&&this.trail===this.camera)return;
  const u=12*Math.min(dt,1/30),q=Math.exp(-u),a=this.lead-this.goal,b=this.trail-this.goal,c=this.camera-this.goal;
  this.lead=this.goal+a*q;this.trail=this.goal+(b+a*u)*q;this.camera=this.goal+(c+b*u+a*u*u*.5)*q;
  if(Math.max(Math.abs(this.camera-this.goal),Math.abs(this.lead-this.goal),Math.abs(this.trail-this.goal))<.01)this.camera=this.lead=this.trail=this.goal;
 }
}
function parse(packet){
 const s=JSON.parse(packet.payload);
 if(!s||s.turn!==packet.turn||s.round!==packet.round||s.phase!==packet.phase||s.ack!==packet.ack||!['aim','fall','over'].includes(s.phase)||![0,1].includes(s.turn)||!Number.isSafeInteger(s.round)||s.round<1||!Number.isSafeInteger(s.ack)||s.ack<0)throw Error('房間資料版本不符');
 const finite=['aim','angle','score','camera','goal','lead','trail','stable','impact','hitKind','age','timeScale','elapsed','top','spawn'];
 if(!finite.every(k=>Number.isFinite(s[k]))||!Array.isArray(s.b)||s.b.length>100||!Array.isArray(s.bag)||s.bag.length>pieces.length||![s.current,s.next,...s.bag].every(k=>Number.isInteger(k)&&!!pieces[k])||!s.b.every(b=>Array.isArray(b)&&b.length===9&&b.every(Number.isFinite)&&Number.isSafeInteger(b[0])&&!!pieces[b[1]])||new Set(s.b.map(b=>b[0])).size!==s.b.length)throw Error('積木狀態不完整');
 return s;
}
class ViewBuffer{
 constructor(){this.frames=[];this.time=0;}
 push(s,at){
  if(this.frames.length&&this.frames.at(-1).s.round>s.round)return;
  if(this.frames.length&&this.frames.at(-1).s.epoch!==s.epoch){this.frames=[];this.time=0;}
  if(this.frames.length&&at<=this.frames.at(-1).at)at=this.frames.at(-1).at+.1;
  if(this.frames.length&&at-this.frames.at(-1).at>240){const old=this.frames.at(-1);this.frames=[{s:old.s,at:at-100}];}
  this.frames.push({s,at});if(this.frames.length>12)this.frames.shift();
 }
 sample(now){
  if(!this.frames.length)return null;const t=Math.max(this.time,now-140);this.time=t;
  while(this.frames.length>1&&this.frames[1].at<=t)this.frames.shift();
  const a=this.frames[0],b=this.frames[1];if(!b||t<=a.at)return a.s;
  const f=clamp((t-a.at)/(b.at-a.at),0,1),lerp=(x,y)=>x+(y-x)*f,older=new Map(a.s.b.map(p=>[p[0],p]));
  // Interpolate by persistent body id. A newly dropped piece begins at the first received position.
  return {...b.s,camera:lerp(a.s.camera,b.s.camera),aim:lerp(a.s.aim,b.s.aim),angle:a.s.angle+norm(b.s.angle-a.s.angle)*f,
    spawn:lerp(a.s.spawn,b.s.spawn),top:lerp(a.s.top,b.s.top),b:b.s.b.map(p=>{let q=older.get(p[0]);return q?[p[0],p[1],lerp(q[2],p[2]),lerp(q[3],p[3]),q[4]+norm(p[4]-q[4])*f,...p.slice(5)]:p;})};
 }
}
globalThis.NekoWorld={World,ViewBuffer,parse,norm};
})();
