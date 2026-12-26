'use strict';
(()=>{
const {W,H,FLOOR,clamp,pieces}=NekoShapes; const canvas=document.getElementById('game'),ctx=canvas.getContext('2d'); let camera=0,extra=0,skyTime=0; for(const p of pieces)if(p.kind==='cake'){p.sprite=new Image();p.sprite.src='./assets/cake.webp';}
const atlas=new Image(),crop=[[16,123,338,244],[377,123,334,246],[734,123,338,246],[1105,124,307,248],[17,469,338,215],[381,412,321,289],[736,425,331,266],[1084,455,351,232],[14,763,341,249],[375,764,340,249],[734,765,341,248],[1095,766,341,247]];
atlas.src='./assets/toys.webp';
function path(c,poly){c.beginPath();poly.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();}
function fillShape(c,poly,fill,stroke='#344b47',width=1.7){path(c,poly);c.fillStyle=fill;c.fill();c.strokeStyle=stroke;c.lineWidth=width;c.lineJoin='round';c.stroke();}
function ellipse(c,x,y,rx,ry,color){c.beginPath();c.ellipse(x,y,rx,ry,0,0,Math.PI*2);c.fillStyle=color;c.fill();}
function line(c,xy,col,width=2){c.beginPath();xy.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.strokeStyle=col;c.lineWidth=width;c.lineCap='round';c.lineJoin='round';c.stroke();}
function rect(c,x,y,w,h,r,color,stroke){c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=color;c.fill();if(stroke){c.strokeStyle=stroke;c.lineWidth=1.5;c.stroke();}}
function art(c,p,x,y,a,ghost=false,scale=1){
 c.save();c.translate(x,y);c.rotate(a);c.scale(scale,scale);
 const index=pieces.indexOf(p);
 if(index>=0){
 const [l,t,w,h]=p.artBounds;
 if(p.sprite?.naturalWidth){
  c.shadowColor='#59382642';c.shadowOffsetY=3;c.shadowBlur=4;
  c.drawImage(p.sprite,l,t+(ghost?1.65*Math.sin(performance.now()*.0038):0),w,h);
 }else if(!p.sprite&&atlas.naturalWidth){
 const bob=ghost?1.65*Math.sin(performance.now()*.0038):0;
 c.shadowColor='#59382642';c.shadowOffsetY=3;c.shadowBlur=4;
 const extra=p.kind==='cat'?4:p.kind==='case'?9:0;
 c.drawImage(atlas,...crop[index],l-1,t-extra+bob-1,w+2,h+extra+2);
 }else fillShape(c,p.poly,p.color||'#f8bd76');
 }else if(false){}
 else{let w=Math.abs(p.poly[0][0]),h=Math.abs(p.poly[0][1]);wood(c,-w,-h,w*2,h*2)}
 c.restore();
}
function wood(c,x,y,w,h){
 const g=c.createLinearGradient(0,y,0,y+h);['#ffedb9','#edb271','#bc7045','#93502d'].forEach((v,i)=>g.addColorStop([0,.22,.83,1][i],v));rect(c,x,y,w,h,4,g,'#915036');
 for(let i=0;i<3;i++)line(c,[[x+5,y+h*(i+1)/4],[x+w*.42,y+h*(i+1)/4+1],[x+w-5,y+h*(i+1)/4]],'#ffedb944',1);
 for(let xx of [x+7,x+w-7])ellipse(c,xx,y+h/2,2,2,'#854428');
}
const scenery=(()=>{
 const bg=document.createElement('canvas'),c=bg.getContext('2d');
 bg.setAttribute('aria-hidden','true');bg.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
 canvas.before(bg);
 const images={};let ready=0,last=-1;
 for(const name of ['fuji','village','sakura']){
  const img=images[name]=new Image();img.onload=()=>ready++;img.src='./assets/'+name+'.webp';
 }
 const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t)};
 const sheet=new Image();sheet.src='./assets/clouds32.webp';
 const heights=[116,45,100,114,87,136,82,135];
 const forms=[4,0,6,2,5,1,3,7,0,4,2,6,3,1,7,5,6,0,3];
 const xs=[296,27,237,88,315,8,244,52,137,301,18,212,332,81,13,283,74,293];
 const widths=[87,81,110,74,67,133,97,70,76,85,96,115,73,128,75,64,112];
 const offset=[0,-11,21,-4,-20,14,3,-16,18,-22,8];
 function paintClouds(d,height){
  if(!sheet.naturalWidth)return;
  const drift=.58*d,mid=height*.5,peak=height*850/1402+.70*d;
  const first=Math.max(0,Math.floor((drift-height-160)/140)),end=Math.ceil((drift+500)/140);
  ctx.save();
  for(let i=first;i<=end;i++){
   const id=forms[i%forms.length],sh=heights[id],w=widths[i%widths.length],h=w*sh/252;
   const band=300+drift-140*i+offset[i%offset.length];
   const y=band+(.035*((i*7)%5-2))*clamp(band-mid,-380,380);
   if(y>=height||y+h<0||y>=peak)continue;
   // Wind shifts a silhouette horizontally. Only the lens determines its altitude.
   const t=skyTime*(.039+.006*(i%6))+i*2.39;
   const x=xs[i%xs.length]+(39+i%4*6)*Math.sin(t)+8*Math.sin(t*1.7+i);
   ctx.globalAlpha=(.68+.065*(i%4))*(.55+.45*smooth((y+h-15)/80))*smooth((peak-y-h+18)/48);
   ctx.drawImage(sheet,id%2*256+2,Math.floor(id/2)*144+4,252,sh,x,y-extra,w,h);
  }
  ctx.restore();
 }
 return function paint(){
  if(ready!==3)return;
  const height=H+extra,d=Math.max(0,-camera);
  if(bg.height!==canvas.height||bg.width!==canvas.width){bg.width=canvas.width;bg.height=canvas.height;last=-1}
  paintClouds(d,height);
  if(d===last)return;last=d;
  
  c.setTransform(2,0,0,2,0,0);
  const deep=smooth((d-160)/1100);
  const grad=c.createLinearGradient(0,0,0,height);
  grad.addColorStop(0,'rgb('+[164-48*deep,226-25*deep,230+9*deep].join(',')+')');
  grad.addColorStop(1,'rgb('+[195-17*deep,240-7*deep,241+10*deep].join(',')+')');
  c.fillStyle=grad;c.fillRect(0,0,W,height);
  for(const [key,start,speed] of [['fuji',850,.70],['village',950,.85],['sakura',600,1]]){
   const y=height*start/1402+d*speed;
   if(y<height)c.drawImage(images[key],0,y,W,height*(1402-start)/1402+0.5)
  }
 }
})();


function render(s,preview,dt){
 skyTime+=dt; camera=s.camera;ctx.setTransform(2,0,0,2,0,0);ctx.clearRect(0,0,W,H);scenery();
 ctx.save();ctx.translate(0,-camera);
 const w=235;ctx.fillStyle='#828f7d';ctx.fillRect(210-w/2+15,FLOOR+22,11,24);ctx.fillRect(210+w/2-26,FLOOR+22,11,24);wood(ctx,210-w/2,FLOOR,w,23);
 if(s.phase==='aim'){
  const {x,a}=preview||{x:s.aim,a:s.angle},y=s.spawn;
  ctx.save();ctx.setLineDash([4,6]);ctx.strokeStyle='#446c65a0';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(x,y+18);ctx.lineTo(x,Math.max(y+18,s.top-1));ctx.stroke();ctx.restore();art(ctx,pieces[s.current],x,y,a,true);
 }
 for(const b of s.b){art(ctx,pieces[b[1]],b[2],b[3],b[4]);if(b[8]){ctx.save();ctx.translate(b[2],b[3]);ctx.rotate(b[4]);path(ctx,pieces[b[1]].poly);ctx.fillStyle='#91e6ff55';ctx.fill();ctx.strokeStyle='#318bbd';ctx.lineWidth=3;ctx.stroke();ctx.restore();}}
 ctx.restore();
}
globalThis.NekoArt={render,canvas};
})();
