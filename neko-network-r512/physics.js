'use strict';
(function(root){
const dot=(a,b)=>a.x*b.x+a.y*b.y, cross=(a,b)=>a.x*b.y-a.y*b.x, sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y}), clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
class Body{
 constructor(poly,x,y,opts={}){
  this.local=poly.map(p=>({x:p[0],y:p[1]}));this.x=x;this.y=y;this.angle=opts.angle||0;this.vx=0;this.vy=0;this.w=0;this.type=opts.type;this.static=!!opts.static;this.density=opts.density||1;
  let area=0, inertia=0;for(let i=0;i<this.local.length;i++){let a=this.local[i],b=this.local[(i+1)%this.local.length],c=cross(a,b);area+=c;inertia+=c*(dot(a,a)+dot(a,b)+dot(b,b));}
  this.mass=Math.max(.1,Math.abs(area)*.5/3400*this.density);this.invMass=this.static?0:1/this.mass;this.inertia=Math.max(1,Math.abs(inertia)/12/3400*this.density);this.invI=this.static?0:1/this.inertia;this.update();
 }
 update(){let c=Math.cos(this.angle),s=Math.sin(this.angle);this.verts=this.local.map(p=>({x:this.x+p.x*c-p.y*s,y:this.y+p.x*s+p.y*c}));this.minX=Math.min(...this.verts.map(p=>p.x));this.maxX=Math.max(...this.verts.map(p=>p.x));this.minY=Math.min(...this.verts.map(p=>p.y));this.maxY=Math.max(...this.verts.map(p=>p.y));}
}
// Convex shapes stay separate for accurate collisions. Welded shapes share a rigid
// center of mass, velocity and angular velocity, not a static anchor to the world.
const rootOf=b=>b.group||b;
function syncGroup(g){
 let c=Math.cos(g.angle),s=Math.sin(g.angle);
 for(let b of g.parts){let x=b.offsetX*c-b.offsetY*s,y=b.offsetX*s+b.offsetY*c;b.x=g.x+x;b.y=g.y+y;b.angle=g.angle+b.offsetAngle;b.vx=g.vx-g.w*y;b.vy=g.vy+g.w*x;b.w=g.w;b.update();}
}
function joinGroup(parts){
 if(parts.length===1){parts[0].group=null;return parts[0];}
 let mass=0,x=0,y=0,vx=0,vy=0;
 for(let b of parts){mass+=b.mass;x+=b.x*b.mass;y+=b.y*b.mass;vx+=b.vx*b.mass;vy+=b.vy*b.mass;}
 x/=mass;y/=mass;vx/=mass;vy/=mass;
 let inertia=0,angularMomentum=0;
 for(let b of parts){let rx=b.x-x,ry=b.y-y;inertia+=b.inertia+b.mass*(rx*rx+ry*ry);angularMomentum+=b.inertia*b.w+b.mass*(rx*(b.vy-vy)-ry*(b.vx-vx));}
 const g={parts:parts.slice(),x,y,angle:0,vx,vy,w:angularMomentum/inertia,mass,inertia,invMass:1/mass,invI:1/inertia,static:false};
 if(parts.some(p=>p.type?.pinned)){g.static=true;g.vx=g.vy=g.w=g.invMass=g.invI=0;}
 for(let b of parts){b.group=g;b.offsetX=b.x-x;b.offsetY=b.y-y;b.offsetAngle=b.angle;}
 syncGroup(g);return g;
}
function kick(b,vx,vy,spin=0){
 const a=rootOf(b),ix=vx*b.mass,iy=vy*b.mass;a.vx+=ix*a.invMass;a.vy+=iy*a.invMass;a.w+=((b.x-a.x)*iy-(b.y-a.y)*ix+spin*b.inertia)*a.invI;if(a.parts)syncGroup(a);
}
function project(v,n){let a=Infinity,b=-Infinity;for(let p of v){let q=dot(p,n);a=Math.min(a,q);b=Math.max(b,q);}return [a,b];}
function near(a,b,tol=5){
 if(a.maxX+tol<b.minX||a.minX-tol>b.maxX||a.maxY+tol<b.minY||a.minY-tol>b.maxY)return false;
 for(let vs of [a.verts,b.verts])for(let i=0;i<vs.length;i++){
  let edge=sub(vs[(i+1)%vs.length],vs[i]),len=Math.hypot(edge.x,edge.y);if(len<1e-7)continue;
  let n={x:-edge.y/len,y:edge.x/len},pa=project(a.verts,n),pb=project(b.verts,n);if(pa[1]+tol<pb[0]||pb[1]+tol<pa[0])return false;
 }
 return true;
}
function collide(a,b){
 if(a.maxX<b.minX||a.minX>b.maxX||a.maxY<b.minY||a.minY>b.maxY)return null;
 let normal,depth=Infinity;
 for(let vs of [a.verts,b.verts])for(let i=0;i<vs.length;i++){
   let edge=sub(vs[(i+1)%vs.length],vs[i]),len=Math.hypot(edge.x,edge.y);if(len<1e-7)continue;
   let n={x:-edge.y/len,y:edge.x/len},pa=project(a.verts,n),pb=project(b.verts,n),d1=pa[1]-pb[0],d2=pb[1]-pa[0];
   if(d1<=0||d2<=0)return null;
   if(Math.min(d1,d2)<depth){depth=Math.min(d1,d2);normal=d1<d2?n:{x:-n.x,y:-n.y};}
 }
 if(!normal)return null;
 const ar=rootOf(a),br=rootOf(b);
 const approach=(ar.vx-br.vx)*normal.x+(ar.vy-br.vy)*normal.y;
 const band=approach>65?1.3:1.05;
 let n=normal,t={x:-n.y,y:n.x},pa=project(a.verts,n),pb=project(b.verts,n),av=a.verts.filter(p=>pa[1]-dot(p,n)<band),bv=b.verts.filter(p=>dot(p,n)-pb[0]<band);
 // At a bevel on a sloping board, a tolerance band can turn an entire
 // rounded corner into a short, load-bearing flat. Keep just the low
 // paw's contact patch for a free cat; let the impulse supply the torque.
 const cat=a.type?.kind==='cat'?a:b.type?.kind==='cat'?b:null;
 const board=cat===a?b:a;
 if(cat&&!cat.group&&board.type?.kind==='board'&&Math.abs(n.x)>.14&&Math.abs(n.y)>.71&&
    (cat===a?n.y:-n.y)>0&&Math.abs(t.x*Math.cos(cat.angle)+t.y*Math.sin(cat.angle))>.88&&
    Math.abs((cat.vy-board.vy)*n.y+(cat.vx-board.vx)*n.x)<50){
  const slope=Math.sin(cat.angle)*n.y+Math.cos(cat.angle)*n.x;
  if(Math.abs(slope)>.045&&Math.cos(cat.angle)>.42){

   // Select the outer edge of the soft belly near the true contact plane.
   const pts=cat===a?av:bv;
   if(pts.length>1){
    const pt=pts.reduce((x,y)=>y.y>x.y?y:x);
    const edge=project(cat===a?bv:av,t),u=dot(pt,t);
    if(u>edge[0]&&u<edge[1]){if(cat===a)av=[pt];else bv=[pt];}
   }
  }
 }
 let aa=project(av,t),bb=project(bv,t),lo=Math.max(aa[0],bb[0]),hi=Math.min(aa[1],bb[1]);
 let locs=hi-lo>5?[lo,hi]:[(lo+hi)*.5];let plane=(pa[1]+pb[0])*.5;
 return {a,b,n,t,depth,points:locs.map(q=>({p:{x:n.x*plane+t.x*q,y:n.y*plane+t.y*q},jn:0,jt:0,target:0}))};
}
function velocity(body,r){return {x:body.vx-body.w*r.y,y:body.vy+body.w*r.x};}
function impulse(a,b,p,i){let ra={x:p.x-a.x,y:p.y-a.y},rb={x:p.x-b.x,y:p.y-b.y};a.vx-=i.x*a.invMass;a.vy-=i.y*a.invMass;a.w-=cross(ra,i)*a.invI;b.vx+=i.x*b.invMass;b.vy+=i.y*b.invMass;b.w+=cross(rb,i)*b.invI;}
function solve(c,friction){
 let {n,t}=c,a=rootOf(c.a),b=rootOf(c.b);
 for(let cp of c.points){let p=cp.p,ra={x:p.x-a.x,y:p.y-a.y},rb={x:p.x-b.x,y:p.y-b.y};
  let rv=sub(velocity(b,rb),velocity(a,ra)),kn=a.invMass+b.invMass+cross(ra,n)**2*a.invI+cross(rb,n)**2*b.invI;
  let j=(cp.target-dot(rv,n))/kn,old=cp.jn;cp.jn=Math.max(0,old+j);j=cp.jn-old;impulse(a,b,p,{x:n.x*j,y:n.y*j});
  rv=sub(velocity(b,rb),velocity(a,ra));let kt=a.invMass+b.invMass+cross(ra,t)**2*a.invI+cross(rb,t)**2*b.invI, prev=cp.jt;
  // A little tangential slip grows with shear/load, after static grip.
  // Keep impact friction and the normal solve separate from steady creep.
  const ideal=prev-dot(rv,t)/kt,grip=.035*cp.jn;
  let mag=Math.abs(ideal);
  if(c.creep&&cp.jn>0&&mag>grip){
   const d=kt*cp.jn;
   mag=grip+(mag-grip)*d/(d+c.creep);
  }
  cp.jt=Math.sign(ideal)*Math.min(mag,friction*cp.jn);
  let f=cp.jt-prev;impulse(a,b,p,{x:t.x*f,y:t.y*f});
 }
}
// Coefficient and cap apply only to the normal component of a fresh impact.
// Resting contacts get no rebound energy. Gel follows its existing adhesion model.
function elasticity(kind){
 switch(kind){
  case 'gel':return 0;
  case 'cake':return .056;
  case 'cat':return .081;
  case 'rice':case 'sushi':return .075;
  default:return .112;
 }
}
function edgeLoss(c,p){
 if(c.points.length!==2)return 0;
 // Interpolate the two local face heights at this end of the patch.
 // Less energy reaches the edge which contacts a fraction later.
 const q=dot(p,c.t);
 function gap(vs,sign){
  let high=-Infinity;
  for(const v of vs) high=Math.max(high,sign*dot(v,c.n));
  let at=-Infinity;
  for(let i=0;i<vs.length;i++){
   const a=vs[i],b=vs[(i+1)%vs.length],lo=dot(a,c.t),hi=dot(b,c.t);
   if(Math.abs(hi-lo)<1e-8)continue;
   const u=(q-lo)/(hi-lo);
   if(u>=-1e-6&&u<=1.000001)at=Math.max(at,sign*((1-u)*dot(a,c.n)+u*dot(b,c.n)));
  }
  return Number.isFinite(at)?Math.max(0,high-at):0;
 }
 return Math.min(.65,(gap(c.a.verts,1)+gap(c.b.verts,-1))*.18);
}
function rebound(c,p,speed,params){
 const {a,b}=c;
 if(speed<=115||!params.bounce)return 0;
 const e=Math.min(elasticity(a.type?.kind),elasticity(b.type?.kind));
 return (1-edgeLoss(c,p))*Math.min(46,speed*e*params.bounce/.05)*Math.min(1,(speed-115)/85);
}
// Test only a constrained root, never immobilise a stack. Cancel the
// alternating component of positional corrections, retaining all momentum.
const chatter=new WeakMap();
function dampReversals(r){
 const dx=r.x-r.oldX,dy=r.y-r.oldY,da=45*(r.angle-r.oldAngle);
 if(!r.braced||r.struck||Math.hypot(dx,dy,da)>.38||Math.hypot(r.vx,r.vy)>13||Math.abs(r.w)>.2){
  chatter.delete(r);return;
 }
 let q=chatter.get(r);
 if(!q||q.a!==r.sideA||q.b!==r.sideB){
  q={a:r.sideA,b:r.sideB,x:r.oldX,y:r.oldY,angle:r.oldAngle,count:0,reverse:0,path:0,active:0,dx:0,dy:0,da:0};
  chatter.set(r,q);
 }
 const length=Math.hypot(dx,dy,da);
 if(length>.0005&&dx*q.dx+dy*q.dy+da*q.da<-.42*length*Math.hypot(q.dx,q.dy,q.da))q.reverse++;
 q.path+=length;
 if(++q.count>=24){
  const net=Math.hypot(r.x-q.x,r.y-q.y,45*(r.angle-q.angle));
  if(q.reverse>=8&&q.path>.045&&net<.21*q.path&&net<.22)q.active=28;
  q.x=r.x;q.y=r.y;q.angle=r.angle;q.count=q.reverse=q.path=0;
 }
 if(q.active>0){
  q.active--;
  if(dx*q.dx+dy*q.dy+da*q.da<0){
   // A pair average suppresses the two-frame buzz; never freeze a slope.
   const k=Math.min(.24,.48*length/Math.hypot(dx-q.dx,dy-q.dy,da-q.da));
   r.x-=(dx-q.dx)*k;r.y-=(dy-q.dy)*k;r.angle-=(da-q.da)*(k/45);
  }
 }
 q.dx=dx;q.dy=dy;q.da=da;
}
function face(r,other,x,y,speed){
 if(r.static)return;
 if(speed>28)r.struck=true;
 if(!r.sideA){r.sideA=other;r.nx=x;r.ny=y}
 else if(x*r.nx+y*r.ny<-.48){r.braced=true;r.sideB=other}
}
const persistent=new WeakMap();
function step(bodies,params,dt=1/120){
 const roots=[...new Set(bodies.map(rootOf))];
 for(let b of roots)if(!b.static){b.oldX=b.x;b.oldY=b.y;b.oldAngle=b.angle;b.sideA=b.sideB=null;b.braced=b.struck=false;b.vy+=params.gravity*dt;b.vx*=Math.exp(-.12*dt);b.vy*=Math.exp(-.10*dt);b.w*=Math.exp(-(params.rotDamping??.22)*dt);b.trialX=b.vx;b.trialY=b.vy;b.x+=b.vx*dt;b.y+=b.vy*dt;b.angle+=b.w*dt;if(b.parts)syncGroup(b);else b.update();}
 let contacts=[];
 for(let i=0;i<bodies.length;i++)for(let j=i+1;j<bodies.length;j++){
  let a=bodies[i],b=bodies[j],ra=rootOf(a),rb=rootOf(b);if(ra===rb||ra.static&&rb.static)continue;let c=collide(a,b);if(!c)continue;
  for(let cp of c.points){let rv=sub(velocity(rb,{x:cp.p.x-rb.x,y:cp.p.y-rb.y}),velocity(ra,{x:cp.p.x-ra.x,y:cp.p.y-ra.y}));let vn=dot(rv,c.n);c.approach=Math.max(c.approach||0,-vn);cp.target=rebound(c,cp.p,-vn,params);}
  contacts.push(c);
 }
 // Reuse only persistent, quiet contacts. Discard impulses across regrouping,
 // changes of normal, contact loss or a new incoming hit.
 for(const c of contacts){
  const a=rootOf(c.a),b=rootOf(c.b),prev=persistent.get(c.a)?.get(c.b);
  c.ra=a;c.rb=b;
  face(a,b,c.n.x,c.n.y,c.approach);face(b,a,-c.n.x,-c.n.y,c.approach);
  c.creep=c.approach<55&&c.a.type?.kind!=='gel'&&c.b.type?.kind!=='gel'?5.8:0;
  c.quiet=Math.abs(a.vx-b.vx)+Math.abs(a.vy-b.vy)<18&&Math.abs(a.w)+Math.abs(b.w)<.34&&c.approach<24;
  if(!prev?.quiet||!c.quiet||prev.ra!==a||prev.rb!==b||dot(prev.n,c.n)<.999||prev.points.length!==c.points.length)continue;
  c.prev=prev;
 }
 for(const c of contacts)if(c.prev){
  const a=c.ra,b=c.rb;
  for(let i=0;i<c.points.length;i++){
   const p=c.points[i],q=c.prev.points[i];
   if(Math.abs(p.p.x-q.p.x)+Math.abs(p.p.y-q.p.y)>2.5)continue;
   p.jn=q.jn*.985;p.jt=q.jt*.985;
   impulse(a,b,p.p,{x:c.n.x*p.jn+c.t.x*p.jt,y:c.n.y*p.jn+c.t.y*p.jt});
  }
  c.prev=null;
 }
 for(const body of bodies)persistent.delete(body);
 for(const c of contacts)if(c.quiet){
  if(!persistent.has(c.a))persistent.set(c.a,new Map());
  persistent.get(c.a).set(c.b,c);
 }

 // Taller towers need more solver passes to transmit weight through many contacts.
 // Keep the original budget for small towers; refine heavy stacks without changing
 // masses, gravity, friction, or bounce.
 const iterations=Math.min(72,18+Math.max(0,roots.length-9)*4);
 for(let n=0;n<iterations;n++)for(let c of contacts)solve(c,params.friction);
 // Project positional errors jointly. Each contact sees earlier corrections
 // on both roots, so two neighbours cannot each push a trapped body a full step.
 // Opposing constraints share the residual. Never inject correction into velocity.
 for(const r of roots){
  r.cx=r.cy=0;
  if(!r.static&&Math.abs(r.trialX)+Math.abs(r.trialY)<18&&Math.abs(r.vx)+Math.abs(r.vy)<18&&Math.abs(r.w)<.28){
   r.cx=(r.vx-r.trialX)*dt;r.cy=(r.vy-r.trialY)*dt;
  }
 }
 const slop=.35,limit=1.45;
 for(let pass=0;pass<6;pass++){
  let change=0;
  for(let i=0;i<contacts.length;i++){
   const c=contacts[pass%2?contacts.length-1-i:i],a=rootOf(c.a),b=rootOf(c.b),n=c.n;
   const target=Math.min(limit,(c.depth-slop)*.72);
   const delta=target-((b.cx-a.cx)*n.x+(b.cy-a.cy)*n.y);
   const old=c.push||0;
   const next=Math.max(0,old+(delta-.07*old)/1.07);
   const diff=next-old;
   if(Math.abs(diff)<.00025)continue;
   c.push=next;change=Math.max(change,Math.abs(diff));
   const q=diff/(a.invMass+b.invMass);
   a.cx-=n.x*q*a.invMass;a.cy-=n.y*q*a.invMass;
   b.cx+=n.x*q*b.invMass;b.cy+=n.y*q*b.invMass;
  }
  if(change<.0015)break;
 }
 for(let b of roots)if(!b.static){
  const f=Math.min(1,limit/(Math.hypot(b.cx,b.cy)||1));
  b.x+=f*b.cx;b.y+=f*b.cy;dampReversals(b);
  if(b.parts)syncGroup(b);else b.update();
 }
 return contacts;
}
root.NekoPhysics={Body,step,collide,near,rootOf,joinGroup,kick};
})(typeof globalThis!=='undefined'?globalThis:window);
