'use strict';
(()=>{
const $=id=>document.getElementById(id), canvas=$('game'), ctx=canvas.getContext('2d',{alpha:false}), pc=$('pieceView').getContext('2d'),{Body,step,near,rootOf,joinGroup,kick}=NekoPhysics;
const BUILD='V0.9.1 · Round 5.28';
// Round 5.26.1: local visual preloader. Nothing in this queue is synchronized
// or awaited by the simulation, network clock, or scene-transition logic.
// First paint and common gameplay assets retain their original eager path.
// Current destination: at most two urgent requests. Background: one idle
// request at a time, never started during a fall/settling or on a weak link.
const preloader=(()=>{
 const jobs=new Map(),active=new Set();
 let started=false,scheduled=false;
 const slow=()=>{const n=navigator.connection;return !!(n&&(n.saveData||/^(slow-2g|2g)$/.test(n.effectiveType)||n.downlink>0&&n.downlink<.8))};
 const add=(img,url,scenes,order,ready=null,future=false)=>{
  let resolve;const promise=new Promise(r=>resolve=r);
  jobs.set(img,{img,url,scenes,order,ready,future,state:'pending',attempt:0,force:false,promise,resolve,decoded:false});
  return img;
 };
 const current=j=>playing&&j.scenes.includes(sceneId());
 const urgent=j=>j.force||current(j);
 const waiting=()=>[...jobs.values()].filter(j=>j.state==='pending');
 // Favor the next destination on an active game; at home follow the natural
 // journey order. The preserved fourth-stage assets are not downloaded early.
 const score=j=>j.force?-100+j.order:current(j)?-50+j.order:
  playing&&j.scenes.includes(sceneId()+1)?j.order:j.order+40;
 const next=check=>waiting().filter(check).sort((a,b)=>score(a)-score(b))[0];
 const mayBackground=()=>!playing||(!slow()&&phase!=='fall'&&phase!=='resolve');
 const candidate=()=>next(j=>!j.future||current(j)||j.force);
 function begin(j,high){
  j.state='loading';j.attempt++;active.add(j);
  const img=j.img;let ended=false,timeout=0;
  const finish=(ok,decoded=false)=>{
   if(ended)return;ended=true;clearTimeout(timeout);
   img.onload=img.onerror=null;active.delete(j);
   if(ok){
    j.state='ready';j.decoded=decoded;
    // The practice scene uses this callback to invalidate its cached tiles.
    try{j.ready?.(img)}finally{j.resolve(true);}
   }else if(j.attempt<3){
    j.state='retry';setTimeout(()=>{j.state='pending';kick()},j.attempt*800);
   }else{j.state='failed';j.resolve(false)}
   kick();
  };
  img.decoding='async';img.fetchPriority=high?'high':'low';
  img.onload=()=>{
   clearTimeout(timeout);
   // Decode explicitly off the drawing path. If a platform rejects decode
   // despite a valid loaded image, retain its ordinary drawImage fallback.
   if(typeof img.decode!=='function'){finish(!!img.naturalWidth);return;}
   timeout=setTimeout(()=>finish(!!img.naturalWidth),12000);
   img.decode().then(()=>finish(!!img.naturalWidth,true),()=>finish(!!img.naturalWidth));
  };
  img.onerror=()=>finish(false);
  timeout=setTimeout(()=>finish(false),35000);
  img.src=j.url+(j.attempt>1?'?retry='+j.attempt:'');
 }
 function kick(){
  if(!started||document.hidden)return;
  for(const j of active)if(urgent(j))j.img.fetchPriority='high';
  // If a background job is already in flight, one urgent job may pass it.
  for(let j;active.size<2&&(j=next(urgent));)begin(j,true);
  if(active.size||scheduled||!candidate())return;
  if(!mayBackground()){
   // Weak active connections wait for a scene/home/network change. A short
   // fall/settling phase is revisited without delaying game execution.
   if(playing&&slow())return;
   scheduled=true;setTimeout(()=>{scheduled=false;kick()},350);return;
  }
  scheduled=true;
  const idle=()=>{
   scheduled=false;
   if(document.hidden||active.size)return;
   const j=next(urgent);
   if(j){kick();return;}
   if(!mayBackground()){kick();return;}
   const task=candidate();if(task)begin(task,false);
  };
  if(typeof window.requestIdleCallback==='function')window.requestIdleCallback(idle,{timeout:900});
  else setTimeout(idle,100);
 }
 function ensure(images){
  const pending=images.map(img=>{const job=jobs.get(img);if(!job)return Promise.resolve(!!img?.naturalWidth);job.force=true;return job.promise});
  kick();return Promise.all(pending);
 }
 function start(){
  if(started)return;started=true;
  // Yield the home screen's first paint before starting nonessential traffic.
  setTimeout(kick,260);
  document.addEventListener('visibilitychange',kick);
  navigator.connection?.addEventListener?.('change',kick);
  window.addEventListener('online',kick);
 }
 return {add,kick,ensure,start,status:()=>[...jobs.values()].map(j=>({url:j.url,state:j.state,decoded:j.decoded,attempt:j.attempt}))};
})();
let netMode=false,netApplying=false,netSeq=0,netSoundSeq=0,netSounds=[],netUiKey='';
const bridge=()=>globalThis.NekoOnline;
const netHost=()=>!!bridge()?.host();
const netAct=()=>netApplying||(!browsing()&&(!netMode||!!bridge()?.canAct()));
const netRemote=()=>netMode&&!netApplying&&!netHost();
const emitCommand=(kind,args={})=>bridge()?.command(kind,args);
function netDisable(){
 const blocked=browsing()||lossPending;

 $('play').classList.toggle('reviewing',blocked);
 $('quitBonus').textContent=stageIndex>=2?'結束加碼，重新旅行':'放棄加碼，前往下一關';
 $('quitBonus').hidden=free||challengeKind!=='bonus'||phase==='won'||(netMode&&!netHost());
 if(blocked){for(const id of ['left','right','ccw','cw','drop','paw','ice','blast','guard','pick','backstep','pawLeft','pawRight'])$(id).disabled=true;$('pawControls').hidden=true;}
 if(!netMode)return;
 const ok=!!bridge()?.canAct()&&!blocked;
 if(!ok)for(const id of ['left','right','ccw','cw','drop','paw','ice','blast','guard'])$(id).disabled=true;
 // These contextual buttons have no separate disabled-state setter in the original offline UI.
 for(const id of ['pawLeft','pawRight','reward-guard','reward-plank','reward-tee','reward-arch','reward-cross','reward-gel'])$(id).disabled=!ok;
 $('again').disabled=$('continueGame').disabled=$('bonusGame').disabled=$('quitBonus').disabled=$('reset').disabled=!netHost()||!bridge()?.available();
 const label=!bridge()?.available()?'等待連線恢復…':clockWaiting&&!terminal()?'等待玩家 '+(player+1)+'…':'玩家 '+(player+1)+' · '+(bridge()?.myTurn()?'你的回合':'觀戰');
 if($('turn').textContent!==label)$('turn').textContent=label;
 if(terminal())$('again').textContent=netHost()?'再玩一局':'等待主揪再戰';
 for(const el of $('rescueChoices').querySelectorAll('button'))el.disabled=!rescueAllowed(+el.dataset.player)||!bridge()?.canRescue(+el.dataset.player);
}

for(const el of document.querySelectorAll('[data-build]'))el.textContent=BUILD;
const W=420,H=520,FLOOR=444,clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const oval=(rx,ry,n=12)=>Array.from({length:n},(_,i)=>[Math.cos(i*2*Math.PI/n)*rx,Math.sin(i*2*Math.PI/n)*ry]);
const catPoly=[[-37,-27],[-21,-32],[21,-32],[37,-27],[41,-7],[38,13],[28,24],[-28,24],[-38,13],[-41,-7]];
const pieces=[
 {name:'橘貓',voice:'orange',desc:'沉穩的老大 · 寬厚身形',kind:'cat',color:'#d89550',light:'#f6d9a6',poly:catPoly.map(([x,y])=>[x*1.12,y*1.02]),density:1.18},
 {name:'灰白貓',voice:'graywhite',desc:'神祕安靜 · 輕巧身形',kind:'cat',color:'#c9c3b8',light:'#f9f6e9',poly:catPoly.map(([x,y])=>[x*.87,y*.93]),density:.82},
 {name:'三花貓',voice:'calico',desc:'聰明活潑 · 小小身形',kind:'cat',color:'#eed7b3',light:'#fff4dc',poly:catPoly.map(([x,y])=>[x*.81,y*.85]),density:.9},
 {name:'御飯糰',desc:'寬平頂 · 較容易承接',kind:'rice',poly:[[-16,-32],[16,-32],[39,13],[36,25],[-36,25],[-39,13]],density:.95},
 {name:'玉子壽司',desc:'長方形 · 平坦好疊',kind:'sushi',poly:[[-47,-18],[-40,-25],[40,-25],[47,-18],[47,16],[40,23],[-40,23],[-47,16]],density:1},
 {name:'小達摩',desc:'圓潤身形 · 容易滾動',kind:'daruma',poly:oval(31,34,12),density:1.02},
 {name:'旅行箱',desc:'方正而沉 · 適合打底',kind:'case',poly:[[-37,-24],[37,-24],[43,-17],[43,20],[36,26],[-36,26],[-43,20],[-43,-17]],density:1.2},
 {name:'富士山',desc:'寬山頂 · 斜面考驗平衡',kind:'mount',poly:[[-17,-29],[17,-29],[47,23],[-47,23]],density:.95},
 {name:'虎斑貓',voice:'tabby',desc:'灰棕色虎紋 · 中等身形',kind:'cat',color:'#9c8b72',light:'#e4d5b8',poly:catPoly.map(([x,y])=>[x*.99,y*.96]),density:1.02},
 {name:'賓士貓',voice:'tuxedo',desc:'黑白燕尾服 · 略高身形',kind:'cat',color:'#303839',light:'#fff9eb',poly:catPoly.map(([x,y])=>[x*.91,y*1.06]),density:.98},
 {name:'黑貓',voice:'black',desc:'純黑毛色 · 金黃色眼睛',kind:'cat',color:'#252d32',light:'#303940',poly:catPoly.map(([x,y])=>[x*.95,y]),density:1},
 {name:'白貓',voice:'white',desc:'純白毛色 · 淡藍色眼睛',kind:'cat',color:'#fffdf7',light:'#fffdf7',poly:catPoly.map(([x,y])=>[x*.96,y*.96]),density:.94}
];
// Calibrated against the existing atlas at its original draw size. The original
// bounding boxes remain the art anchors, and original mass/inertia are retained.
const calibratedPolys=[[[44.63,10.14],[41.64,16.71],[35.4,21.01],[24.12,23.06],[-11.93,23.58],[-32.68,22.03],[-38.41,19.74],[-41.91,16.73],[-44.9,9.13],[-44.35,0.71],[-41.04,-9.56],[-28.6,-32.5],[-24.87,-35.48],[25.66,-35.22],[28.31,-32.26],[40.77,-10.34],[44.63,2.25]],[[31.08,-11.25],[33.91,-3.29],[34.78,8.17],[33.5,12.53],[30.29,16.68],[26.44,18.98],[19.5,20.61],[-13.38,21.08],[-24.05,19.91],[-30.73,16.43],[-33.06,13.47],[-34.56,9.1],[-34.13,-2.12],[-31.73,-9.84],[-21.47,-31.45],[-19.44,-32.76],[18.39,-32.99],[20.17,-32.35]],[[20.96,-27.22],[28.22,-11.8],[31.64,-2.07],[32.04,8.71],[30.86,12.29],[27.73,16.09],[19.17,19.09],[-3.04,19.52],[-20.2,19.09],[-25.36,17.81],[-28.31,15.91],[-31.07,12.51],[-32.24,9.15],[-31.84,-1.85],[-28.82,-10.93],[-19.58,-29.75],[-17.74,-30.54],[18.86,-29.89]],[[37.31,14.46],[33.52,19.77],[27.92,22.33],[17.05,23.75],[-17.05,23.75],[-27.93,22.33],[-31.75,20.93],[-35.28,18.17],[-37.82,11.9],[-37.57,7.27],[-35.51,0.93],[-25.39,-15.18],[-15.28,-26.06],[-8.86,-29.82],[-2.18,-31.46],[4.24,-31.22],[8.85,-29.82],[14.26,-26.77],[19.16,-22.29],[30.59,-8.06],[35.25,0.21],[37.56,7.26]],[[45.38,-4.81],[44.81,12.53],[42.61,17.48],[37.67,20.4],[9.37,21.79],[-34.03,21.09],[-40.99,19.27],[-44.82,15.01],[-46.23,0.75],[-44.54,-10.78],[-41.2,-17.61],[-35.4,-21.01],[-6.24,-23.32],[29.49,-21.93],[38.47,-19.63],[41.48,-17.39],[43.97,-13.09]],[[12.09,-29.85],[17.2,-26.03],[21.94,-20.27],[25.3,-13.79],[28.67,-3.67],[29.86,3.3],[29.86,11.71],[28.28,18.65],[25.73,23.66],[22.41,27.45],[14.15,31.75],[4.66,32.95],[-6.45,32.95],[-16.72,31.04],[-23.79,26.5],[-26.71,22.95],[-29.46,16.75],[-30.25,3.3],[-26.69,-10.9],[-21.54,-20.99],[-14.65,-28.17],[-4.82,-32.47],[7.0,-31.99]],[[41.52,-11.72],[41.79,13.44],[40.75,19.04],[37.18,22.78],[24.03,25.04],[-25.1,25.04],[-35.62,23.46],[-40.5,19.69],[-41.79,14.12],[-41.79,-11.72],[-40.75,-16.4],[-37.41,-19.95],[-12.27,-30.91],[1.72,-32.27],[11.21,-31.14],[37.15,-19.95],[40.49,-16.4]],[[45.74,16.68],[43.96,19.27],[35.37,21.56],[-35.65,21.56],[-43.43,19.73],[-46.01,16.66],[-46.01,14.07],[-44.14,10.21],[-20.66,-22.79],[-17.72,-25.51],[-14.54,-26.86],[-5.32,-27.79],[9.93,-27.56],[17.19,-25.5],[21.2,-21.63],[45.74,13.87]],[[-21.25,-34.17],[21.52,-33.93],[23.08,-33.27],[25.44,-30.25],[38.08,-4.18],[39.53,7.7],[38.58,12.15],[36.69,15.41],[32.88,18.45],[28.58,20.1],[14.74,21.53],[-20.83,21.29],[-28.81,20.1],[-35.01,17.28],[-39.29,10.97],[-39.53,0.32],[-36.87,-9.19],[-25.23,-31.87]],[[32.8,-11.5],[35.48,-2.38],[35.93,10.12],[34.39,14.99],[31.54,18.82],[24.69,22.42],[12.15,23.73],[-18.22,23.73],[-24.45,22.69],[-31.54,19.08],[-34.84,14.47],[-35.94,11.15],[-36.38,4.14],[-35.49,-2.89],[-33.7,-9.66],[-21.81,-35.52],[-19.74,-36.73],[19.29,-36.73],[22.04,-35.26]],[[34.7,-9.13],[37.26,0.04],[37.02,11.89],[32.45,18.48],[28.12,20.66],[19.3,22.15],[-19.3,22.4],[-29.06,20.66],[-32.48,18.96],[-35.66,15.81],[-38.19,8.71],[-36.56,-5.41],[-25.12,-31.56],[-22.86,-34.22],[-20.89,-35.15],[19.69,-35.15],[23.51,-32.51]],[[35.54,-8.74],[37.88,-0.59],[37.88,9.46],[36.5,13.22],[33.73,16.76],[29.34,19.35],[21.62,21.03],[-17.38,21.51],[-28.89,19.83],[-33.52,17.46],[-36.03,14.9],[-38.58,8.03],[-37.18,-4.43],[-34.83,-10.9],[-23.3,-32.8],[-20.63,-34.16],[20.38,-34.16],[23.76,-32.09]]];
for(let i=0;i<pieces.length;i++){
 const p=pieces[i],old=p.poly,x=old.map(v=>v[0]),y=old.map(v=>v[1]);
 const l=Math.min(...x),t=Math.min(...y),w=Math.max(...x)-l,h=Math.max(...y)-t;
 p.artBounds=[l,t,w,h];
 const reference=new Body(old,0,0,{density:p.density});
 p.originalMass=reference.mass;p.originalInertia=reference.inertia;
 p.poly=calibratedPolys[i];
}
// Round 3: collision coordinates follow the visible contact faces.
// Only the newcomers use these shapes and densities.
const additions=[
 ['蜻蜓橡皮擦','袖套平整 · 左右留點餘裕','eraser',88,47,.88,
 [[-43,-14],[-40,-19],[-29,-23],[29,-23],[40,-19],[43,-14],[43,14],[40,19],[29,23],[-29,23],[-40,19],[-43,14]]],
 ['牧場牛奶','直放長高 · 橫放更穩','milk',52,78,.84,
 [[-19,-36],[-17,-39],[17,-39],[19,-36],[26,-18],[26,36],[23,39],[-23,39],[-26,36],[-26,-18]]],
 ['星星筆記本','寬扁書背 · 適合搭橋','book',100,39,.89,
 [[-50,-11],[-47,-16],[-33,-19],[33,-19],[47,-16],[50,-11],[50,11],[47,16],[33,19],[-33,19],[-47,16],[-50,11]]],
 ['長崎蛋糕','平頂厚切 · 穩穩承接','cake',78,52,.76,
 [[-39,-15],[-37,-21],[-32,-26],[32,-26],[37,-21],[39,-15],[39,22],[36,26],[-36,26],[-39,22]]],
 ['午餐肉罐頭','罐底平穩 · 側放要小心','can',74,52,1.12,
 [[-37,-21],[-35,-24],[-27,-26],[27,-26],[35,-24],[37,-21],[37,21],[35,24],[27,26],[-27,26],[-35,24],[-37,21]]]
];
// The other four experimental sprites are archived in the 5.26 package.
for(const [name,desc,kind,w,h,density,poly] of additions){
 if(kind!=='cake')continue;
 const sprite=new Image();
 pieces.push({name,desc,kind,density,poly,artBounds:[-w/2,-h/2,w,h],sprite});
}

// Round 5.18: each destination has two regular souvenirs.
// Collision vertices follow the actual transparent sprite, not its image rectangle.
const basePieceCount=pieces.length;
const destinationDesigns=[{"name":"巾著袋","kind":"kinchaku","stage":0,"density":0.92,"w":79,"h":75.409,"poly":[[-10.593,-36.268],[6.823,-36.627],[15.441,-34.114],[26.752,-24.059],[36.627,2.514],[38.243,12.568],[38.243,17.595],[35.73,25.675],[32.139,29.984],[26.214,33.755],[21.366,35.37],[12.927,36.268],[-17.595,35.909],[-24.957,33.934],[-29.805,31.241],[-33.216,28.009],[-35.73,23.88],[-36.986,19.391],[-38.243,5.745],[-27.65,-21.905],[-17.416,-33.755]]},{"name":"日式燈籠","kind":"lantern","stage":0,"density":0.82,"w":65,"h":78.142,"poly":[[-25.219,22.732],[-28.415,17.404],[-30.724,9.59],[-31.434,1.954],[-31.079,-5.505],[-29.481,-13.142],[-26.639,-19.891],[-14.563,-36.407],[-11.721,-37.295],[5.15,-37.828],[14.74,-36.585],[26.817,-19.535],[29.481,-12.787],[30.902,-6.038],[31.079,7.104],[28.415,17.049],[24.686,23.265],[13.852,36.407],[10.833,37.295],[-6.393,37.65],[-13.142,36.762]]},{"name":"三色團子","kind":"dango","stage":1,"density":0.93,"w":104,"h":40.418,"poly":[[-33.8,17.609],[-37.345,16.664],[-41.6,14.3],[-44.2,11.7],[-50.582,1.773],[-50.582,-1.064],[-43.964,-12.173],[-41.364,-14.773],[-36.873,-17.373],[-33.091,-18.318],[19.145,-18.554],[22.455,-17.845],[48.927,-3.664],[50.345,-1.536],[50.345,1.773],[49.164,3.427],[24.345,16.664],[17.255,18.318]],"parts":[[[-32.715,-0.209],[[14.042,-12.909],[14.042,13.8],[6.951,17.109],[3.878,17.818],[-1.085,17.818],[-4.631,16.873],[-8.885,14.509],[-11.485,11.909],[-17.867,1.982],[-17.867,-0.855],[-11.249,-11.964],[-8.649,-14.564],[-4.158,-17.164],[-0.376,-18.109],[6.242,-17.636],[9.788,-16.218]]],[[-6.813,-0.051],[[12.013,-13.776],[12.013,13.406],[8.94,16.006],[3.74,18.133],[-2.169,18.369],[-5.478,17.66],[-9.024,16.006],[-12.097,13.406],[-12.097,-13.067],[-8.315,-16.139],[-2.878,-18.267],[1.376,-18.503],[5.394,-17.794],[9.413,-15.903]]],[[18.56,-0.232],[[-13.597,13.823],[-13.597,-13.596],[-8.397,-17.141],[-3.906,-18.323],[0.585,-18.323],[3.894,-17.614],[7.44,-15.959],[10.04,-14.068],[12.64,-10.996],[15.712,-3.905],[15.712,4.368],[12.876,10.513],[10.749,13.35],[5.785,16.895],[3.185,17.841],[-1.306,18.55],[-7.924,17.368]]],[[41.896,-0.047],[[-7.859,4.183],[-7.859,-4.09],[5.377,-4.09],[7.032,-3.617],[8.45,-1.49],[8.45,1.819],[7.977,2.765],[6.323,3.947]]]]},{"name":"滑雪雪鏡","kind":"goggles","stage":1,"density":0.86,"w":95,"h":55.273,"poly":[[-45.989,-5.614],[-45.341,-7.125],[-33.466,-18.568],[-28.5,-22.023],[-23.75,-23.75],[-7.773,-26.125],[12.955,-25.693],[23.75,-23.75],[32.386,-19.864],[45.341,-7.341],[45.989,-5.182],[45.557,10.148],[33.898,20.943],[29.364,23.75],[20.943,25.909],[-21.375,25.909],[-31.307,22.886],[-45.773,9.932]],"parts":[[[-20.681,-0.079],[[20.681,-26.262],[20.681,16.704],[10.101,24.261],[4.703,25.988],[-0.694,25.988],[-4.365,25.34],[-10.626,22.965],[-13.217,21.238],[-25.092,10.011],[-25.524,8.067],[-25.308,-5.535],[-24.66,-7.046],[-12.785,-18.489],[-7.819,-21.944],[-3.069,-23.671],[4.703,-25.183],[12.908,-26.046]]],[[20.56,-0.119],[[-20.776,16.744],[-20.776,-26.222],[-7.606,-25.574],[3.19,-23.631],[9.451,-21.256],[11.826,-19.745],[24.781,-7.222],[25.428,-5.063],[25.428,8.971],[24.996,10.267],[13.337,21.062],[8.803,23.869],[0.383,26.028],[-5.447,26.028],[-9.765,24.733]]]]},{"name":"蜻蜓橡皮擦","kind":"mono","stage":3,"density":1,"w":88,"h":52.6,"poly":[[-29.8,24.7],[-38.8,21.1],[-40.8,19.3],[-42.4,16.1],[-42.8,-11.1],[-42,-15.3],[-40.4,-17.9],[-38,-19.9],[-28,-24.5],[15.8,-24.9],[29,-24.3],[38.8,-19.3],[41,-16.9],[42.4,-12.7],[42.4,14.9],[41.6,17.5],[39,20.7],[29.6,24.7]]},{"name":"紅白救生圈","kind":"lifebuoy","stage":3,"density":0.82,"w":88,"h":88,"poly":[[-40.468,15.782],[-42.71,7.705],[-42.514,-8.898],[-41.207,-17.32],[-36.01,-24.089],[-24.408,-35.829],[-17.699,-41.221],[-9.249,-42.692],[7.528,-42.888],[16.245,-41.96],[34.25,-24.089],[40.279,-17.665],[42.324,-9.21],[42.127,7.939],[39.725,16.203],[22.343,34.139],[16.054,40.266],[7.665,42.342],[-9.347,41.95],[-17.775,40.173],[-24.27,34.389],[-35.344,22.412]],"parts":[[[-0.775,-32.274],[[17.02,-9.685],[7.516,13.258],[-7.727,13.258],[-16.924,-8.946],[-8.475,-10.417],[8.303,-10.614]]],[[21.282,-22.796],[[-14.54,3.78],[-5.037,-19.164],[12.968,-1.293],[18.997,5.131],[-3.762,14.558]]],[[31.19,-0.7],[[8.535,16.903],[-13.67,7.705],[-13.67,-7.538],[9.089,-16.965],[11.134,-8.51],[10.938,8.638]]],[[21.02,21.374],[[-4.966,18.892],[-14.278,-3.59],[-3.5,-14.368],[18.704,-5.171],[1.323,12.765]]],[[-0.822,31.289],[[-16.954,8.884],[-7.68,-13.505],[7.563,-13.505],[16.875,8.976],[8.487,11.053],[-8.525,10.661]]],[[-22.648,21.456],[[14.147,-3.672],[4.873,18.717],[-1.621,12.933],[-12.696,0.957],[-17.82,-5.674],[3.368,-14.45]]],[[-32.186,-0.673],[[12.906,-7.565],[12.906,7.678],[-8.283,16.455],[-10.525,8.377],[-10.329,-8.225],[-9.022,-16.648]]],[[-22.961,-22.757],[[5.262,-18.463],[14.459,3.741],[3.681,14.52],[-18.247,5.437],[-13.049,-1.331],[-1.448,-13.071]]]]},{"name":"上高地布丁","kind":"kamipurin","stage":2,"density":0.98,"w":76,"h":68.195,"poly":[[-36.516,18.825],[-28.105,-26.836],[-25.701,-29.64],[-14.887,-32.043],[3.138,-32.844],[12.35,-32.444],[21.562,-31.242],[28.372,-27.637],[36.382,18.425],[35.181,25.234],[29.173,29.64],[19.96,31.643],[11.549,32.444],[-11.682,32.444],[-20.094,31.643],[-29.306,29.64],[-33.712,27.237],[-36.516,22.43]]},{"name":"上高地蘋果派","kind":"kamipie","stage":2,"density":0.9,"w":90,"h":49.307,"poly":[[-44.679,1.77],[-43.393,0.0],[-32.036,-7.08],[-7.821,-15.677],[23.464,-24.274],[27.536,-24.274],[34.607,-21.746],[37.393,-19.723],[43.179,-12.137],[44.679,-7.08],[42.536,21.493],[41.679,23.516],[40.179,24.274],[-42.964,24.274],[-44.036,23.769],[-44.679,22.504]]},{"name":"河童公仔","kind":"kappa","stage":2,"density":0.92,"w":61,"h":81.479,"poly":[[-29.12,-23.238],[-27.377,-26.724],[-17.792,-36.89],[-11.692,-39.36],[-2.396,-40.521],[11.982,-39.505],[18.663,-36.89],[27.087,-27.595],[29.411,-23.383],[30.282,-7.407],[26.942,30.5],[24.908,35.438],[22.875,37.471],[17.792,40.086],[-16.049,40.521],[-19.389,39.795],[-22.73,38.052],[-25.344,35.583],[-27.377,30.5],[-30.282,-6.826]]},{"name":"上高地蘋果果醬","kind":"kamijam","stage":2,"density":1.02,"w":72,"h":62.6,"poly":[[-36,-4.1],[-33.8,-26.9],[-31.8,-29.1],[-28.8,-29.9],[-5.4,-31.3],[19.6,-30.9],[28.8,-29.9],[33.2,-28.1],[35.8,-5.1],[35.6,20.9],[33,26.5],[30,28.7],[26,29.9],[11.4,30.9],[-13,30.9],[-25,30.1],[-30.8,28.3],[-34,25.5],[-35.8,20.9]]}];
const souvenirParts=[];
const souvenirAssemblies={};
for(const d of destinationDesigns){
 const p={name:d.name,kind:d.kind,stage:d.stage,density:d.density,poly:d.poly,artBounds:[-d.w/2,-d.h/2,d.w,d.h],sprite:new Image()};
 pieces.push(p);
 if(d.parts){
  souvenirAssemblies[d.kind]=d.parts.map(([offset,poly],i)=>{
   const part={name:p.name,kind:p.kind,density:p.density,poly,assemblyArt:p,assemblyOffset:offset,assemblyLead:i===0};
   souvenirParts.push(part);
   return [part,...offset];
  });
 }
}
const isNormalPiece=p=>pieces.includes(p)||!!p?.assemblyArt;
const sameToy=(a,b)=>a===b||!!(a&&b&&a.type?.assemblyArt&&b.type?.assemblyArt&&a.structureId&&a.structureId===b.structureId);
const liveObjectCount=()=>bodies.slice(1).filter(b=>!b.type.assemblyArt||b.type.assemblyLead).length;
function assemblyCenter(b){
 const [dx,dy]=b.type.assemblyOffset,c=Math.cos(b.angle),s=Math.sin(b.angle);
 return {x:b.x-c*dx+s*dy,y:b.y-s*dx-c*dy,angle:b.angle};
}

function pieceBody(type,x,y,a){
 const b=new Body(type.poly,x,y,{angle:a,type,density:type.density,static:!!type.pinned});
 if(type.originalMass!==undefined){b.mass=type.originalMass;b.invMass=1/b.mass;b.inertia=type.originalInertia;b.invI=1/b.inertia;}
 return b;
}
const debugCollision=new URLSearchParams(location.search).get('debug')==='collision';
const rectPoly=(w,h)=>[[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]];
const gauge=14;
const bar=(name,w,h,density)=>({name,kind:'board',poly:rectPoly(w,h),density});
const boardCap=bar('T 板',148,gauge,.65*17/gauge),boardStem=bar('T 板',gauge,58,.85*35/gauge);
const archCap=bar('ㄇ板',190,gauge,.58*17/gauge),archLeg=bar('ㄇ板',gauge,60,.68*24/gauge);
const rotatedBoard=(length,rotation)=>({name:'X 木',kind:'board',poly:rectPoly(length,gauge).map(([x,y])=>[x*Math.cos(rotation)-y*Math.sin(rotation),x*Math.sin(rotation)+y*Math.cos(rotation)]),density:.7*18/gauge,woodSize:[length,gauge],woodAngle:rotation});
const crossBeam=rotatedBoard(140,Math.PI/4),crossArm=rotatedBoard(63,-Math.PI/4),crossOffset=38.5/Math.SQRT2;
const compound={...souvenirAssemblies,cross:[[crossBeam,0,0],[crossArm,crossOffset,-crossOffset],[crossArm,-crossOffset,crossOffset]],tee:[[boardCap,0,-28],[boardStem,0,8]],arch:[[archCap,0,-28.5],[archLeg,-78,8.5],[archLeg,78,8.5]]};
// A compliant silicone bumper. Rounded lobes have different reaches, so
// rotating the preview changes the footprint. The hull bridges soft valleys.
const lobes=[12.8,12.8,11.8,13.6,12,13.3,12.7].map((r,i)=>{
 const a=(i-.5)*2*Math.PI/7-.5*Math.PI;return [r*Math.cos(a),r*Math.sin(a),a]
});
const gelPoly=lobes.flatMap(([x,y,a],i)=>{
 // Two yielding top lobes create a short level seat at the neutral angle.
 const angles=i===0?[-.74,-.47,0]:i===1?[0,.47,.74]:[-.32,0,.32].map(t=>a+Math.PI/2+t);
 return angles.map(t=>[x+4.3*Math.sin(t),y-4.3*Math.cos(t)]);
});
const rewardPieces={
 gel:{name:'黏黏球',kind:'gel',poly:gelPoly,density:.48},
 plank:{name:'━',desc:'選擇位置與角度 · 需要水平支撐',kind:'board',poly:rectPoly(190,gauge),density:.7*150/190*18/gauge},
 tee:{name:'┳',desc:'選擇位置與角度',kind:'tee',density:.75},
 arch:{name:'Π',desc:'選擇位置與角度',kind:'arch',density:.7},
 cross:{name:'X 木',desc:'四向承接 · 可旋轉成十字支撐',kind:'cross',density:.7}
};
const rewardMeta={guard:{icon:'╲_╱'},plank:{icon:'━'},tee:{icon:'┳'},arch:{icon:'Π'},cross:{icon:'✕'},gel:{icon:'✿'}};
const pinnedGel={...rewardPieces.gel,pinned:true};
const defaults={gravity:750,friction:.85,bounce:.05,platform:235,motionRate:.90,rotDamping:.35,stableHold:1.5};const params={...defaults};
let bodies=[],base,score=0,best=0,players=1,player=0,lastPlayer=0,nowPiece,nextPiece,angle=0,aim=210,phase='aim',camera=0,pendingTime=0,stableTime=0,dropBody,lastTs=0,acc=0,overTime=0,frame=0,dragging=false,bag=[];
try{best=Number(localStorage.getItem('neko-090-best')||0)||0;}catch{}
let guardActive=false,successfulDrops=0,cardDrops=0,ramps=[],earned=new Set(),rewards=[],placingReward=null,structureLinks=[],dropIsBonus=false,rewardMenuOpen=false,fastMilestones=false;
const activePiece=()=>placingReward?rewardPieces[placingReward]:nowPiece;
const ownedRewards=()=>free?Object.keys(rewardMeta).filter(k=>k!=='guard'||!guardActive):rewards;
const usableRewards=()=>ownedRewards().filter(k=>k!=='guard'||!guardActive);
const cardCycle=['plank','plank','tee','tee','arch','arch','cross','cross'];
const milestones=()=>{
 const step=fastMilestones?2:5,queue=[];
 for(let n=2*step;n<=cardDrops+step;n+=step)queue.push([cardCycle[(n/step-2)%cardCycle.length],n]);
 // A separate award between wood milestones. Preserve every original board.
 for(let n=6*step+(fastMilestones?1:2);n<=cardDrops+step;n+=2*step)queue.push(['gel',n]);
 return queue.sort((a,b)=>a[1]-b[1]);
};
let lives=[],goalHeight=500,selectedGoal=500,goalReached=false,goalHold=0,goalCount=0,goalProgress=0,checkpoint=null,lastSupport=new Set(),clearedGoals=0;
let lossPending=false,quietSample=null;
const terminal=()=>phase==='over'||phase==='won';
let stageIndex=0,challengeKind='main',stageQualified=false,turnConsumed=false,avatars=[0,1,2,3];
const stageHeight=i=>[500,700,900][Math.min(i,2)],BONUS_HEIGHT=250;
const avatarSrc=i=>'./assets/avatar-'+(avatars[i]??i)+'.png';
const goalName=()=>'第 '+(stageIndex+1)+' 關'+(challengeKind==='bonus'?' · 加碼':'');
function awardMilestones(){if(free)return [];
 const hits=[],guardKey=-1-stageIndex;
 if(successfulDrops>=5&&!earned.has(guardKey)){
  earned.add(guardKey);rewards.unshift('guard');hits.push('guard');
 }
 for(let [key,n] of milestones())if(cardDrops>=n&&!earned.has(n)&&!(key==='gel'&&hits.length)){earned.add(n);rewards.push(key);hits.push(key);}
 if(hits.length)sound('reward',hits.length);
 return hits;
}
function spendReward(key){if(free)return true;const i=ownedRewards().indexOf(key);if(i<0)return false;ownedRewards().splice(i,1);return true;}
let powerMode=null,pawTarget=null,directPaw=false,bonds=[],iceContactTime=new Map(),powerHint="",hintTime=0,hoverBody=null,impact=false,contactSoundPlayed=false,rocking=false,timeScale=1,effects=[],contactAge=10;
const palette=['#347d69','#a57529','#b45572','#426d9f'];
const playerColors=['#64ac96','#e2af64','#df8fa4','#85a7d4'];
function randPiece(){if(!bag.length){bag=pieces.filter(p=>free||p.stage===undefined||p.stage===stageIndex);for(let i=bag.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[bag[i],bag[j]]=[bag[j],bag[i]];}}return bag.pop();}
let ac;
const clips={},audioFiles={eagle:'./assets/eagle-call.wav',finale:'./assets/finale.mp3',impact:'./assets/impact.wav',win:'./assets/win.wav'};
for(const p of pieces)if(p.voice)audioFiles[p.voice]='./assets/landing-'+p.voice+'.wav';
for(const p of pieces)if(p.voice)audioFiles['daily-'+p.voice]='./assets/daily-'+p.voice+'.wav';
// Prefer the packaged copy. Recover an individual failed decode from its asset.
const audioLoads=new Set(),retryAudio=new Map();
function loadClip(context,name,url){
 if(clips[name]||audioLoads.has(name)||performance.now()<(retryAudio.get(name)||0))return;
 audioLoads.add(name);
 const decode=bytes=>new Promise((resolve,reject)=>context.decodeAudioData(bytes,resolve,reject));
 (async()=>{
  try{
   const bytes=Uint8Array.from(atob(NEKO_LOCAL_AUDIO[url]),c=>c.charCodeAt(0)).buffer;
   clips[name]=await decode(bytes);
  }catch{
   if(location.protocol==='file:')throw Error('local audio unavailable');
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6500);
   try{
    const r=await fetch(url,{signal:controller.signal});
    if(!r.ok)throw Error('audio fetch');
    clips[name]=await decode(await r.arrayBuffer());
   }finally{clearTimeout(timer)}
  }
  retryAudio.delete(name);
 })().catch(()=>retryAudio.set(name,performance.now()+1800)).finally(()=>audioLoads.delete(name));
}
let audioProbe,probeTime=-1,probeWall=0,lastResume=-Infinity;
function discardLoop(){
 if(!purr)return;
 clearTimeout(purr.timer);clearTimeout(purr.breathTimer);
 try{purr.src.stop()}catch{}
 purr.g.disconnect();purr=null;
}
function unlockAudio(gesture=false){
 if(!$('sound').checked||document.hidden)return false;
 try{
  const now=performance.now();
  // Detect a resumed page whose audio clock has actually stopped. Only replace
  // a frozen context after confirming the stall across separate user inputs.
  const stalled=gesture&&ac?.state==='running'&&probeTime===ac.currentTime&&now-probeWall>850;
  if(!ac||ac.state==='closed'||stalled){
   const old=ac;
   const fresh=new (window.AudioContext||window.webkitAudioContext)();
   discardLoop();closingTune=null;ac=fresh;preparePuff();
   if(old&&old.state!=='closed')old.close().catch(()=>{});
   lastResume=-Infinity;probeTime=-1;
   for(const [name,url] of Object.entries(audioFiles))loadClip(ac,name,url);
  }else if(retryAudio.size){
   for(const name of retryAudio.keys())loadClip(ac,name,audioFiles[name]);
  }
  if(ac.state!=='running'){
   probeTime=-1;
   if(gesture||now-lastResume>350){
    lastResume=now;
    ac.resume().catch(()=>{});
   }
  }
  if(gesture&&ac.state==='running'&&probeTime!==ac.currentTime){
   probeWall=now;probeTime=ac.currentTime;
  }
  return ac.state==='running';
 }catch{return false}
}
function audioFocus(){
 if(!ac||document.hidden||!$('sound').checked)return;
 probeTime=-1;
 unlockAudio();
 clearTimeout(audioProbe);
 const current=ac,at=current.currentTime;
 audioProbe=setTimeout(()=>{
  if(document.hidden||!$('sound').checked||ac!==current)return;
  if(current.state!=='running')unlockAudio();
  else if(current.currentTime===at){probeTime=at;probeWall=performance.now()-400}
 },400);
}
function wakeOnInput(){
 if(playing||ac||!$('onlineLobby').hidden)unlockAudio(true);
}
for(const event of ['pointerdown','touchend','keydown'])window.addEventListener(event,wakeOnInput,{passive:true,capture:true});
window.addEventListener('pageshow',audioFocus);
window.addEventListener('focus',audioFocus);
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){clearTimeout(audioProbe);discardLoop();probeTime=-1}
 else audioFocus();
});
const landingFx=new Map();
let rewardFxTimer=0;
function rewardFeedback(n){
 const el=$('rewardGain');el.replaceChildren();
 const amount=document.createElement('b');amount.textContent='+'+Math.max(1,n);el.append(amount);
 for(let i=0;i<4;i++){const sparkle=document.createElement('i');sparkle.style.setProperty('--spark-angle',(i*83+30)+'deg');sparkle.style.setProperty('--spark-delay',(i*38)+'ms');el.append(sparkle);}
 el.hidden=false;el.getAnimations().forEach(a=>a.cancel());el.animate([{opacity:0,transform:'translateY(6px) scale(.85)'},{opacity:1,transform:'translateY(-8px) scale(1.04)',offset:.26},{opacity:1,transform:'translateY(-16px) scale(1)',offset:.66},{opacity:0,transform:'translateY(-27px) scale(.97)'}],{duration:1300,easing:'ease-out'});
 $('guard').classList.remove('reward-flash');void $('guard').offsetWidth;$('guard').classList.add('reward-flash');
 clearTimeout(rewardFxTimer);rewardFxTimer=setTimeout(()=>{el.hidden=true;$('guard').classList.remove('reward-flash');},1300);
}
// A soft contact puff. Mix impacts less than 55 ms apart as one burst.
// It uses the audio clock and starts without loading another asset.
let puffAudio=null,lastPuff=-1;
function preparePuff(){
 if(!puffAudio||puffAudio.ac!==ac){
  // The approved C waveform is packaged as unmodified 16-bit, 44100 Hz mono PCM.
  // Prepare synchronously on audio unlock, as in 5.16, so contact still starts immediately.
  const bytes=Uint8Array.from(atob(NEKO_LOCAL_AUDIO['./assets/grass_C.wav']),c=>c.charCodeAt(0));
  const pcm=new DataView(bytes.buffer),rate=pcm.getUint32(24,true),count=pcm.getUint32(40,true)/2;
  const buf=ac.createBuffer(1,count,rate),data=buf.getChannelData(0);
  for(let i=0;i<count;i++)data[i]=pcm.getInt16(44+i*2,true)/32768;
  puffAudio={ac,buf};lastPuff=-1;
 }
}
function puffSound(){
 preparePuff();const now=ac.currentTime;
 if(now-lastPuff<.055)return;
 const src=ac.createBufferSource(),g=ac.createGain();
 src.buffer=puffAudio.buf;g.gain.value=now-lastPuff<.15?.15:.235;
 lastPuff=now;src.connect(g);g.connect(ac.destination);src.start();
}
function sound(type,n=0,bodyId=0,flat=false){
 if(type==='reward')rewardFeedback(n);
 if(type==='gel'&&bodyId)gelMotion.set(bodyId,{axis:n,at:performance.now(),press:Number.isInteger(flat)&&flat>0?flat:0});
 if(type==='cat'&&bodyId)landingFx.set(bodyId,performance.now());
 if(netMode&&netHost()){netSounds.push([++netSoundSeq,type,n,bodyId,flat]);if(netSounds.length>12)netSounds.shift();}
 if(!unlockAudio())return;
 if(type==='poof'){puffSound();return;}
 if(type==='eagle'){if(!clips.eagle)return;const src=ac.createBufferSource(),g=ac.createGain();src.buffer=clips.eagle;src.playbackRate.value=n?1.06:1;g.gain.value=n?.23:.37;src.connect(g);g.connect(ac.destination);src.start();return;}
 if(type==='gel'){
  const o=ac.createOscillator(),g=ac.createGain(),t=ac.currentTime;
  o.frequency.setValueAtTime(345,t);o.frequency.exponentialRampToValueAtTime(740,t+.032);o.frequency.exponentialRampToValueAtTime(395,t+.1);
  g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(.09,t+.012);g.gain.exponentialRampToValueAtTime(.001,t+.125);
  o.connect(g);g.connect(ac.destination);o.start(t);o.stop(t+.13);return;
 }
 if(type==="chirp"){chirp(n);return;}if(type==="startle"){voice(n,.21,1.25);return;}
 if(type==="reward"){
  // A short original metallic two-note reward. No full meow or music.
  for(const [f,delay,length,amp,kind] of [[1174,.0,.13,.09,'triangle'],[1760,.065,.21,.075,'sine'],[2348,0,.065,.027,'sine'],[3520,.065,.09,.022,'sine']]){
   const o=ac.createOscillator(),g=ac.createGain(),t=ac.currentTime+delay;o.type=kind;o.frequency.setValueAtTime(f,t);g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(amp,t+.006);g.gain.exponentialRampToValueAtTime(.001,t+length);o.connect(g);g.connect(ac.destination);o.start(t);o.stop(t+length+.01);
  }return;
 }
 if(['clock','timeout','rescue','life'].includes(type)){
  const notes=type==='clock'?[[700,.07,0,.055]]:type==='timeout'?[[660,.13,0,.095],[430,.18,.10,.07]]:type==='rescue'?[[480,.14,0,.09],[720,.22,.12,.07]]:[[860,.14,0,.06],[1080,.20,.1,.055]];
  for(const [f,length,delay,amp] of notes){const o=ac.createOscillator(),g=ac.createGain(),t=ac.currentTime+delay;o.type='sine';o.frequency.setValueAtTime(f,t);g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(amp,t+.009);g.gain.exponentialRampToValueAtTime(.001,t+length);o.connect(g);g.connect(ac.destination);o.start(t);o.stop(t+length+.01);}
  return;
 }
 const key=type==='win'?'win':type==='cat'?n:'impact';
 if(!clips[key])return;
 const src=ac.createBufferSource(),g=ac.createGain();src.buffer=clips[key];
 src.playbackRate.value=({count:1.45-n*.13,land:1.8,fail:.65,drop:1.52})[type]||1;
 g.gain.value=({count:.32,drop:.25,land:.42,cat:.32,impact:.74,fail:.78,win:.63})[type]||.45;
 src.connect(g);g.connect(ac.destination);src.start();
}
let free=false,playing=false,undo=null,localTestStage=0;
// Clock is authoritative on the simulation owner; view mode is strictly local.
const TURN_SECONDS=30;
const clockPhase=()=>!lossPending&&(phase==='aim'||(phase==='resolve'&&!turnConsumed)||(phase==='fall'&&!!powerMode&&clock>0));
let turnSerial=0,clock=TURN_SECONDS,clockRunning=false,clockWaiting=false,clockTick=6,timeoutUntil=0,clockUi='',timeClockAt=0;
let browseMode=false,browseY=0,browseDrag=null,reviewTime=0,reviewFrom=0,reviewDuration=0,reviewReturn=null;
const browsing=()=>browseMode;
function newTurn(){if(!netMode||bridge()?.myTurn())returnTop();turnConsumed=false;clockUi='';turnSerial++;clock=TURN_SECONDS;clockRunning=false;clockWaiting=false;clockTick=6;timeClockAt=0;timeoutUntil=0;}
// The inspection lens is local. The physics, network snapshots and next-piece
// coordinates always refer to the automatic camera, even during a drag.
let inspectY=null,returning=null;
// Local camera only. Never move the launch point, scoring plane or physics
// coordinates for a shot. Count one board once and exclude new airborne pieces.
let fallShot=null,fallLead=0;
function resetShot(){fallShot=null;fallLead=0}
function followCollapse(dt){
 if(!dt)return;
 if(browsing()||inspectY!==null||phase==='won'||!playing){resetShot();return}
 const lost=phase==='over';
 if(!fallShot&&(lost||camera>-65||powerMode||gesture||goalCount)){fallLead=0;return}
 const group=[],seen=new Set();
 for(const b of bodies){
  if((lossPending&&b.minY>H+3)||b===base||b.static||b===dropBody&&!contactSoundPlayed||(!b.counted&&!b.bonus)||b.vy<65)continue;
  const key=b.structureId||b;
  if(seen.has(key))continue;
  seen.add(key);group.push(b);
 }
 // Use the median of the downward-moving mass. One outlier cannot
 // pull the frame away from the story, even during a long fall.
 group.sort((a,b)=>a.y-b.y);
 const n=group.length,mid=n>>1;
 const cluster=n>=2&&group[mid].vy>90;
 if(!fallShot){
  fallLead=cluster?fallLead+dt:0;
  if(fallLead<.085)return;
  fallShot={y:camera,speed:0,target:camera,quiet:0,ending:0};
 }
 const f=fallShot;
 if(lost){
  f.target=0;f.ending+=dt;
 }else if(lossPending&&!cluster){
  f.target=Math.max(f.target,f.y);f.quiet=0;
 }else if(cluster){
  const a=group[mid],b=group[(n-1)>>1];
  const y=(a.y+b.y)*.5,vy=Math.min((a.vy+b.vy)*.5,820);
  f.target=clamp(Math.max(f.target,y+vy*.13-235),camera,0);
  f.quiet=0;
 }else{
  // Hold the last composition while support changes. The live camera may
  // still be converging from the old summit, so never chase it backwards.
  const supported=bodies.slice(1).every(b=>lastSupport.has(b)&&Math.hypot(b.vx,b.vy)<12&&Math.abs(b.w)<.24);
  f.quiet=supported?f.quiet+dt:0;
  if(f.quiet>=.32){
   const summit=Math.min(0,highest()-205);
   f.target=summit===0?0:Math.abs(camera-summit)<1.25?camera:summit;
  }else if(!supported){
   // A second wave can arrive before the tower settles.
   f.target=Math.max(f.y,f.target);
  }
 }
 const w=lost?15:f.quiet>=.32?9:14;
 const gap=f.y-f.target,v=f.speed+w*gap,decay=Math.exp(-w*dt);
 f.y=Math.min(0,f.target+(gap+v*dt)*decay);f.speed=(f.speed-w*v*dt)*decay;
 if(lost){
  if(f.ending>.55){f.y=0;f.speed=0;if($('gameOver').hidden)renderEndPanel()}
 }else if(!cluster&&f.quiet>=.32&&(f.target!==0||camera===0)&&Math.abs(f.y-camera)<.4&&Math.abs(f.speed)<6)resetShot();
}
const lens=()=>inspectY??fallShot?.y??camera;
function resetLens(){inspectY=null;returning=null}
function returnTop(place=false){
 if(inspectY===null)return false;
 if(!returning){
  returning={from:inspectY,t:0,duration:clamp(.22+(inspectY-camera)*.00042,.22,.58),turn:turnSerial,piece:activePiece(),place:false};
 }
 if(place)returning.place=true;
 return true;
}
function lensFrame(dt){
 if(inspectY===null)return;
 if(terminal()||!playing||browsing()){resetLens();return;}
 if(returning?.place&&(!netAct()||!$('sheet').hidden||rewardMenuOpen||powerMode))returning.place=false;
 if(goalCount||(!free&&clock<=.66&&(!netMode||bridge()?.myTurn())))returnTop();
 if(!returning){inspectY=clamp(inspectY,camera,0);if(inspectY-camera<.1)resetLens();return}
 const q=returning;q.t+=dt;
 inspectY=q.from+(camera-q.from)*reviewEase(q.t/q.duration);
 if(q.t>=q.duration){
  resetLens();
  if(q.place&&netAct()&&phase==='aim'&&q.turn===turnSerial&&q.piece===activePiece()&&!powerMode&&!goalCount&&$('sheet').hidden&&(free||clock>.03))drop();
 }
}
function resetBrowse(){if(finale){cutTune();finale=false}resetLens();browseMode=false;browseDrag=null;reviewReturn=null;browseY=camera;$('play').classList.remove('reviewing');$('reviewExit').hidden=true;}
function startReview(){
 if(browsing()||phase!=='won')return;
 clearGesture();stopHold();browseMode=true;browseY=reviewFrom=camera;reviewTime=0;reviewReturn=null;reviewDuration=clamp(1.6+Math.abs(camera)/200,2,7);
 $('reviewExit').textContent=free?'返回練習場':'返回通關畫面';$('reviewExit').hidden=false;updateUI();
}
function leaveBrowse(){if(browsing()&&!reviewReturn)reviewReturn={from:browseY,t:0};}
const reviewEase=t=>.5-.5*Math.cos(Math.PI*clamp(t,0,1));
function browseFrame(dt){
 followCollapse(dt);
 lensFrame(dt);
 if(!browseMode)return;if(!(phase==='won'||free&&phase==='aim')){resetBrowse();updateUI();return;}
 if(reviewReturn){reviewReturn.t+=dt;browseY=reviewReturn.from+(camera-reviewReturn.from)*reviewEase(reviewReturn.t/.45);if(reviewReturn.t>=.45){resetBrowse();updateUI();}return;}
 reviewTime+=dt;
 if(reviewTime<reviewDuration)browseY=reviewFrom*(1-reviewEase(reviewTime/reviewDuration));
 else if(reviewTime<reviewDuration+.65)browseY=0;
 else browseY=reviewFrom*reviewEase((reviewTime-reviewDuration-.65)/reviewDuration);
 if(reviewTime>=2*reviewDuration+.65){resetBrowse();updateUI();}
}
function viewReady(){return !document.hidden&&playing;}
const sevenSeg=['abcdef','bc','abdeg','abcdg','bcfg','acdfg','acdefg','abc','abcdefg','abcdfg'];
function setDigits(n){
 const ds=String(n).padStart(2,'0');const el=$('turnDigits');el.setAttribute('aria-label',ds+' 秒');
 for(let i=0;i<2;i++)for(const seg of el.children[i].children)seg.classList.toggle('lit',sevenSeg[+ds[i]].includes(seg.dataset.seg));
}
function showClock(){
 const inChallenge=playing&&!free,alert=performance.now()<timeoutUntil;
 const show=inChallenge&&(clockPhase()&&!goalCount&&(clockRunning||clockWaiting)||alert);
 const c=$('turnClock'),number=$('turnDigits'),wait=$('turnWait');
 const seconds=Math.max(0,Math.min(30,clock)),digit=alert?0:Math.ceil(seconds);
 if(show)c.style.setProperty('--clock',(seconds/30*100).toFixed(1)+'%');
 const sig=[show,clockWaiting,clockRunning,digit,alert].join(':');
 if(sig!==clockUi){
  clockUi=sig;c.hidden=!show;c.classList.toggle('urgent',digit<=3&&!clockWaiting);c.classList.toggle('expired',alert);c.classList.toggle('waiting',clockWaiting);
  number.hidden=!alert&&(!clockRunning||digit>3);setDigits(digit);
  wait.hidden=!clockWaiting;wait.textContent='等待玩家返回';
  c.setAttribute('aria-label',clockWaiting?'等候玩家回來':'操作時間剩餘 '+digit+' 秒');
 }
 const skip=!(netMode&&netHost()&&phase==='aim'&&!goalCount&&bridge()?.canSkip?.());if($('skipTurn').hidden!==skip)$('skipTurn').hidden=skip;
}
function advanceClock(ts){
 const last=timeClockAt;
 const ready=!clockPhase()||goalCount||!netMode||bridge()?.clockReady?.(turnSerial);
 clockWaiting=!free&&clockPhase()&&!goalCount&&!ready;
 clockRunning=!free&&clockPhase()&&!goalCount&&!clockWaiting;
 if(!clockRunning){timeClockAt=0;showClock();return;}
 timeClockAt=ts;const dt=last?Math.min(.25,Math.max(0,(ts-last)/1000)):0;
 clock=Math.max(0,clock-dt);
 const count=Math.ceil(clock);
 if(count>0&&count<=3&&count<clockTick){clockTick=count;sound('clock',count);}
 if(clock<=0&&phase!=='aim'){if(powerMode){cancelPower();clearGesture();}clockRunning=false;showClock();return;}
 if(clock<=0&&netMode&&(bodies.length>=161||bodies.length+(compound[nowPiece.kind]?.length||1)>164)){clockRunning=false;showClock();message('本局已達測試容量上限，請重新開始','guard');return;}
 if(clock<=0){
  if(!netMode||bridge()?.myTurn())returnTop();if(placingReward){placingReward=null;}
  timeoutUntil=ts+1050;sound('timeout');clearGesture();stopHold();
  const was=netApplying;netApplying=true;try{
   if(powerMode)cancelPower();rewardMenuOpen=false;if(!netMode||bridge()?.myTurn())panel();drop();
   if(phase==='fall'){clockRunning=false;message('時間到！自動放下','guard');}
   else{clock=0;clockRunning=false;timeoutUntil=0;}
  }finally{netApplying=was;}
 }
 showClock();
}
function skipTurn(){
 if(!netHost()||!bridge()?.canSkip?.()||phase!=='aim'||goalCount)return false;
 clearGesture();stopHold();powerMode=null;pawTarget=null;placingReward=null;rewardMenuOpen=false;if(isEagle(bird))flyAway();
 player=(player+1)%players;lastPlayer=player;aim=210;angle=placingReward?0:pickupPose();newTurn();message('暫時略過離線玩家，保留原積木','guard');updateUI();saveCheckpoint();return true;
}

const atlas=new Image(),crop=[[16,123,338,244],[377,123,334,246],[734,123,338,246],[1105,124,307,248],[17,469,338,215],[381,412,321,289],[736,425,331,266],[1084,455,351,232],[14,763,341,249],[375,764,340,249],[734,765,341,248],[1095,766,341,247]];
atlas.src='./assets/toys.webp';
function path(c,poly){c.beginPath();poly.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();}
function fillShape(c,poly,fill,stroke='#344b47',width=1.7){path(c,poly);c.fillStyle=fill;c.fill();c.strokeStyle=stroke;c.lineWidth=width;c.lineJoin='round';c.stroke();}
function ellipse(c,x,y,rx,ry,color){c.beginPath();c.ellipse(x,y,rx,ry,0,0,Math.PI*2);c.fillStyle=color;c.fill();}
function line(c,xy,col,width=2){c.beginPath();xy.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.strokeStyle=col;c.lineWidth=width;c.lineCap='round';c.lineJoin='round';c.stroke();}
function rect(c,x,y,w,h,r,color,stroke){c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=color;c.fill();if(stroke){c.strokeStyle=stroke;c.lineWidth=1.5;c.stroke();}}
// Render a miniature and its contact shadow once, at the playfield's 2x density.
// Keep catalog and preview drawing at their native scale. Expressions remain live.
const toyCache=new Map();
// Share the same near-eye-level projection in play, the catalog and previews.
// Keep the atlas silhouette (including its alpha) and contact edges unchanged.
let eggView;
function drawAtlasPiece(c,i,x,y,w,h){
 if(pieces[i].kind!=='sushi'){c.drawImage(atlas,...crop[i],x,y,w,h);return}
 if(!eggView){
  const [u,v,sw,sh]=crop[i],view=document.createElement('canvas');
  view.width=sw;view.height=sh;
  const g=view.getContext('2d');
  if(!g||g.isContextLost?.()){c.drawImage(atlas,u,v,sw,sh,x,y,w,h);return}
  g.drawImage(atlas,u,v,sw,sh,0,0,sw,sh);
  // Foreshorten the top plane, enlarge the roll face and keep the bottom bevel.
  g.globalCompositeOperation='source-atop';
  const planes=[[13,13],[63,41],[83,54],[193,193]];
  for(let k=1;k<planes.length;k++){
   const [s,d]=planes[k-1],[end,to]=planes[k];
   g.drawImage(atlas,u,v+s,sw,end-s,0,d,sw,to-d);
  }
  eggView=view;
  view.addEventListener('contextlost',()=>{eggView=null;toyCache.delete(pieces[i])});
 }
 c.drawImage(eggView,x,y,w,h);
}

function toyTile(p){
 let tile=toyCache.get(p);if(tile)return tile;
 const [x,y,w,h]=p.artBounds,l=Math.floor(x)-9,t=Math.floor(y)-17;
 const pic=document.createElement('canvas');pic.width=2*Math.ceil(x+w-l+10);pic.height=2*Math.ceil(y+h-t+10);
 const pen=pic.getContext('2d');if(!pen||pen.isContextLost?.())return null;
 pen.scale(2,2);art(pen,p,-l,-t,0);
 tile={pic,l,t};toyCache.set(p,tile);
 pic.addEventListener('contextlost',()=>toyCache.delete(p));
 return tile;
}
function art(c,p,x,y,a,ghost=false,scale=1){
 if(p.assemblyArt){
  if(p.assemblyLead){const pose=assemblyCenter({type:p,x,y,angle:a});art(c,p.assemblyArt,pose.x,pose.y,a,ghost,scale);}
  return;
 }
 if(c===ctx&&p.artBounds&&(p.sprite||atlas).naturalWidth){
  const tile=toyTile(p);
  if(tile){
   c.save();c.translate(x,y);c.rotate(a);c.scale(scale,scale);
   const {pic,l,t}=tile;
   c.drawImage(pic,l,t+(ghost?1.65*Math.sin(performance.now()*.0038):0),pic.width/2,pic.height/2);
   c.restore();return;
  }
 }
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
 drawAtlasPiece(c,index,l-1,t-extra+bob-1,w+2,h+extra+2);
 }else fillShape(c,p.poly,p.color||'#f8bd76');
 }else if(p.kind==='gel'){drawGel(c)}else if(compound[p.kind]){for(const [part,dx,dy] of compound[p.kind])art(c,part,dx,dy,0)}
 else if(p.woodSize){const [w,h]=p.woodSize;c.rotate(p.woodAngle);wood(c,-w/2,-h/2,w,h)}
 else{let w=Math.abs(p.poly[0][0]),h=Math.abs(p.poly[0][1]);wood(c,-w,-h,w*2,h*2)}
 c.restore();
}
function drawGel(c){
 const bead=(x,y,r,colors)=>{
  const g=c.createRadialGradient(x-.33*r,y-.47*r,.06*r,x,y,r);
  colors.forEach((v,i)=>g.addColorStop([0,.45,.84,1][i],v));ellipse(c,x,y,r,r,g);
 };
 const tones=['#ffe8fd','#ebb0f9','#bb75d2','#985fba'];
 for(const [x,y] of lobes)bead(x,y,4.75,tones);
 bead(0,0,13.15,['#fff0fc','#edb5f5','#be7ad6','#9b5cba']);
 for(const [x,y,r] of [[-5,-3,4],[5,-5,3.2],[2,5,3.6]]){
  ellipse(c,x+.2,y+1,r+.3,r,'#9952ae55');bead(x,y,r,tones);ellipse(c,x-1,y-1.4,1.25,.85,'#fff9ffdf');
 }
 ellipse(c,-6,-9,2.3,1.1,'#fff4fcdd');
}
function wood(c,x,y,w,h){
 const g=c.createLinearGradient(0,y,0,y+h);['#ffedb9','#edb271','#d58e58','#b57749'].forEach((v,i)=>g.addColorStop([0,.22,.83,1][i],v));rect(c,x,y,w,h,3.6,g);c.lineWidth=.8;c.strokeStyle='#a66540ac';c.stroke();
 for(let i=0;i<3;i++)line(c,[[x+5,y+h*(i+1)/4],[x+w*.42,y+h*(i+1)/4+1],[x+w-5,y+h*(i+1)/4]],'#ffedb944',1);
 for(let xx of [x+7,x+w-7])ellipse(c,xx,y+h/2,1.7,1.7,'#965839b0');
}
// A dropped board can have more than one body. Exclude every part until
// the assembly actually contacts the stack, even during a power action.
function highest(){
 const airborne=phase==='fall'&&dropBody&&!contactSoundPlayed?rootOf(dropBody):null;
 let h=FLOOR;
 for(const b of bodies)if((!b.static||b.type?.pinned)&&rootOf(b)!==airborne&&b.maxY<FLOOR+120)h=Math.min(h,b.minY);
 return h;
}
// Physics can approve a new elevation, but an intermittent contact cannot
// pause or restart a pan. Reset all three stages together on a scene change.
let viewGoal=0,lead=0,trail=0,skyTime=0;
function resetView(){viewGoal=lead=trail=camera}
function followTower(settled,allSupported,support){
 if(!settled||!allSupported)return;
 if(phase==='fall'&&(!dropBody||!contactSoundPlayed||!support.has(dropBody)))return;
 if((phase==='fall'||phase==='resolve')&&stableTime<.08)return;
 const target=Math.min(0,highest()-205);
 if(target===0||Math.abs(target-viewGoal)>1.2)viewGoal=target;
}
function advanceCamera(dt){
 if(!dt||terminal()||(phase==='fall'&&!contactSoundPlayed))return;
 if(camera===viewGoal&&lead===camera&&trail===camera)return;
 // Closed-form update of three cascaded dampers on the display clock.
 // A change of destination preserves position, velocity and acceleration.
 const u=12*dt,q=Math.exp(-u),a=lead-viewGoal,b=trail-viewGoal,c=camera-viewGoal;
 lead=viewGoal+a*q;
 trail=viewGoal+(b+a*u)*q;
 camera=viewGoal+(c+b*u+a*u*u*.5)*q;
 if(Math.max(Math.abs(camera-viewGoal),Math.abs(lead-viewGoal),Math.abs(trail-viewGoal))<.01){
  camera=viewGoal;resetView();
 }
}
function pointY(){return Math.min(camera+115-(netMode?0:extra*.68),highest()-78);}
// Loose pebbles live outside the inventory. Only the host integrates these bodies.
// Width and height in world units. A slot has a stable hull across saves.
const gravel=[
 [7.4,3.6,'#c9b7a2','#847364'],
 [10.7,5.3,'#b3b5b6','#646378'],
 [5.5,2.9,'#c2c0b4','#7b776e'],
 [14.2,6.45,'#b5afb2','#726677'],
 [8.2,4.1,'#c3ada1','#826866'],
 [10.2,4.9,'#a9b4b1','#676777']
];
const chips=[
 [[-.5,.16],[-.29,-.39],[.21,-.5],[.49,-.02],[.4,.5],[-.41,.5]],
 [[-.5,.12],[-.43,-.26],[-.16,-.5],[.27,-.34],[.5,.2],[.42,.5],[-.43,.5]],
 [[-.5,.17],[-.29,-.46],[.15,-.5],[.48,-.08],[.41,.5],[-.39,.5]],
 [[-.5,.22],[-.37,-.31],[.11,-.5],[.39,-.21],[.5,.27],[.45,.5],[-.46,.5]],
 [[-.5,.04],[-.36,-.29],[.14,-.5],[.37,-.32],[.5,.23],[.41,.5],[-.4,.5]],
 [[-.5,.24],[-.34,-.37],[-.07,-.5],[.39,-.28],[.5,.08],[.43,.5],[-.44,.5]]
];
let stones=[];
function pebble(i,offset=0){
 const [w,h]=gravel[i],poly=chips[i].map(([a,b])=>[w*a,h*b]);
 const b=new Body(poly,210+offset,FLOOR-h/2,{type:{kind:'stone'},density:6});
 b.index=i;
 return b;
}
function newGravel(rng=Math.random){
 // The small broad chip sits under one side of a centred cat. A loose
 // pair and three singles leave different stretches of bare wood each time.
 const sign=()=>rng()<.5?-1:1,range=(a,b)=>a+(b-a)*rng();
 const center=sign()*range(8.3,13.3),pair=sign(),pairX=pair*range(63,92);
 const x=[0,pairX,center+Math.sign(center)*range(11.5,16.5),center,0,-pair*range(55,99)];
 for(const i of [4,0]){
  const valid=[];
  for(let pos=-106;pos<=106;pos++){
   if(Math.abs(pos)<(pos*center<0?56:44))continue;
   if(x.every((v,j)=>!v||Math.abs(v-pos)>(gravel[i][0]+gravel[j][0])/2+4))valid.push(pos);
  }
  x[i]=valid[Math.floor(rng()*valid.length)];
 }
 return x.map((p,i)=>seatChip(i,p));
}
function stonesState(){
 return stones.map(b=>[b.index,b.x,b.y,b.angle,b.vx,b.vy,b.w]);
}
function loadStones(rows){
 stones=rows.map(([i,x,y,angle,vx,vy,w])=>{
  const b=pebble(i);Object.assign(b,{x,y,angle,vx,vy,w});b.update();return b;
 });
}
function drawPebbles(){
 for(const b of stones){
  const [w,h,light,dark]=gravel[b.index];
  ctx.save();ctx.translate(b.x,b.y);ctx.rotate(b.angle);ctx.lineJoin='round';
  const shade=ctx.createLinearGradient(-.08*w,-h*.5,.08*w,h*.5);
  shade.addColorStop(0,'#f6edda');shade.addColorStop(.29,light);shade.addColorStop(.94,dark);
  const corners=b.local;
  ctx.beginPath();
  for(let i=0;i<corners.length;i++){
   const o=corners[(i+corners.length-1)%corners.length],p=corners[i],q=corners[(i+1)%corners.length];
   ctx[i?'lineTo':'moveTo'](.16*o.x+.84*p.x,.16*o.y+.84*p.y);
   ctx.quadraticCurveTo(p.x,p.y,.16*q.x+.84*p.x,.16*q.y+.84*p.y);
  }
  ctx.closePath();ctx.fillStyle=shade;ctx.fill();ctx.strokeStyle='#645750ad';ctx.lineWidth=.62;ctx.stroke();
  ctx.clip();
  path(ctx,[[-w*.51,h*.34],[-w*.23,-h*.42],[w*.18,-h*.48],[-w*.07,-h*.1]]);
  ctx.fillStyle='#fff6db77';ctx.fill();
  path(ctx,[[w*.08,h*.54],[w*.28,-h*.28],[w*.55,h*.05],[w*.46,h*.52]]);
  ctx.fillStyle='#47384c38';ctx.fill();ctx.restore();
 }
}

function validPebbles(rows){
 return Array.isArray(rows)&&rows.length<=gravel.length&&rows.every(r=>Array.isArray(r)&&r.length===7&&r.every(Number.isFinite)&&Number.isInteger(r[0])&&gravel[r[0]])&&new Set(rows.map(r=>r[0])).size===rows.length;
}
// Round 5.16. Coordinates are texels on panel A, at the original aspect.
// The single visual outline is clipped from the approved atlas artwork.
// Split the top edge into convex patches so the gaps remain real.
const logImage=new Image();logImage.src='./assets/timber-a.png';
const logSX=params.platform/707, logSY=.298;
// Leave the little knot intact. Fit the less detailed grain at its sides
// to the span between posts. The collider uses the very same mapping.
const logFit=u=>u<=296?u*260/296:u<=428?u-36:392+(u-428)*318/282;
const logX=u=>(logFit(u)-355)*logSX, logY=v=>(v-17)*logSY;
const logEdge=new Path2D('M1 23 L7 17 L40 17 L56 11 Q59 4 68 3 Q74 2 87 10 Q134 20 173 17 L196 16 Q214 5 221 4 Q238 3 231 15 Q232 20 283 17 C327 18 350 6 375 9 C398 9 408 21 485 17 Q505 17 509 16 Q527 6 536 13 L541 18 Q623 17 635 13 Q650 4 661 13 L670 16 L703 17 L709 23 L709 90 L703 96 Q575 95 502 97 Q477 101 449 97 Q413 95 260 98 Q232 108 208 97 Q135 96 7 97 L1 91Z');
const logProfile=[
 [[2,48],[5,31],[10,22],[17,17],[686,17],[696,19],[701,24],[705,32],[709,50],[707,73],[702,88],[695,96],[15,96],[8,89],[4,78]],
 [[39,17],[55,11],[76,9],[98,11],[143,17],[143,33],[39,33]],
 [[55,12],[59,6],[65,3],[71,2],[78,4],[87,10],[89,26],[55,26]],
 [[193,17],[211,7],[221,3],[227,3],[232,5],[233,9],[230,24],[193,24]],
 [[284,17],[330,11],[358,8],[372,8],[388,10],[425,17],[425,34],[284,34]],
 [[506,17],[519,11],[529,10],[536,12],[542,17],[542,30],[506,30]],
 [[573,17],[619,14],[653,12],[682,17],[682,33],[573,33]],
 [[627,15],[642,9],[650,8],[659,9],[668,15],[668,26],[627,26]],
 [[202,88],[275,88],[261,98],[247,103],[226,106],[207,98]],
 [[419,89],[528,89],[509,97],[476,101],[447,99]]
].map(poly=>poly.map(([x,y])=>[logX(x),logY(y)]));
const logRelief=logProfile.slice(1).map(poly=>new Body(poly,210,FLOOR,{static:true}));
// The whole relief shares one static root, as the old single knot did.
// Extra facets must not raise the solver iteration budget for the tower.
for(const patch of logRelief.slice(1))patch.group=logRelief[0];
function seatChip(i,x){
 const b=pebble(i,x),l=b.minX-210,r=b.maxX-210;
 let top=0;
 for(const poly of logProfile)for(let k=1;k<poly.length;k++){
  const [a,y]=poly[k-1],[z,v]=poly[k];if(z<=a||l>z||r<a)continue;
  const q=v>y?Math.max(l,a):Math.min(r,z);
  top=Math.min(top,y+(q-a)*(v-y)/(z-a));
 }
 b.y+=top;b.update();return b;
}
let barkAtlas,coolBark,warmBark;
function lightOnBark(color){
 const layer=document.createElement('canvas');layer.width=710;layer.height=108;
 const g=layer.getContext('2d');g.drawImage(barkAtlas,0,0);
 g.globalCompositeOperation='source-in';g.fillStyle=color;g.fillRect(0,0,710,108);
 return layer;
}
// The steel tongue enters the middle of the log, behind its cut edge.
function guardBracket(c,x,sign){
 c.save();c.translate(x,FLOOR);c.scale(sign,1);
 const plate=[[-12,-.7],[-10.4,-2.5],[2,6.65],[5,6.65],[5,14.4],[-.9,14.4],[-12,6.1]];
 const metal=c.createLinearGradient(-9.8,-2,-14,4.1);
 metal.addColorStop(0,'#afb9bd');metal.addColorStop(.22,'#e1e7e5');
 metal.addColorStop(.69,'#b1bdc0');metal.addColorStop(1,'#8c989e');
 fillShape(c,plate.map(([a,b])=>[a,b+.7]),'#74402347','#74402333',.55);
 fillShape(c,plate,metal,'#64696b',.65);
 line(c,[[-11.1,-.53],[-10.3,-1.5],[1.8,7.5]],'#fffbecbf',.68);
 const u=-7,v=4.7;
 ellipse(c,u,v+.32,2.07,2.07,'#5b6266');
 ellipse(c,u,v-.1,1.61,1.61,'#ccd4d5');
 ellipse(c,u-sign*.4,v-.6,.86,.8,'#fff9e2');
 const shade=c.createLinearGradient(-3,0,.3,0);
 shade.addColorStop(0,'#47241000');shade.addColorStop(1,'#47241072');
 path(c,plate);c.clip();c.fillStyle=shade;c.fillRect(-3,0,4,17);
 c.restore();
}
function timberEnds(c,w){
 c.save();
 for(const sign of [1,-1]){
  c.save();c.translate(210-sign*w/2,FLOOR);c.scale(sign,1);
  line(c,[[.65,2.3],[.65,21.1]],'#834623d4',.83);
  line(c,[[1.4,2.8],[1.4,19.8]],'#ffdc9c75',.5);
  c.restore();
 }
 c.restore();
}
function timber(c){
 c.save();c.translate(210,FLOOR);c.scale(logSX,logSY);c.translate(-355,-17);
 if(!barkAtlas&&logImage.naturalWidth){
  const raw=document.createElement('canvas');raw.width=710;raw.height=108;
  const paint=raw.getContext('2d');paint.clip(logEdge);
  paint.drawImage(logImage,0,0);
  // Extend the existing grain through the old rounded corners. Only
  // the perimeter is toned back, preserving knots and inlaid shadows.
  paint.drawImage(logImage,25,17,18,80,1,17,24,80);
  paint.drawImage(logImage,671,17,15,80,686,17,23,80);
  const edge=paint.createLinearGradient(0,9,0,98);
  edge.addColorStop(0,'#eab879');edge.addColorStop(.24,'#e09b58');
  edge.addColorStop(.72,'#b47846');edge.addColorStop(1,'#90613e');
  paint.lineJoin='round';paint.lineWidth=8;paint.strokeStyle=edge;
  paint.globalAlpha=.65;paint.stroke(logEdge);paint.globalAlpha=1;
  paint.strokeStyle='#865232b0';paint.lineWidth=2.7;paint.stroke(logEdge);

  paint.fillStyle='#ffe2a824';paint.fillRect(0,0,710,108);
  barkAtlas=document.createElement('canvas');barkAtlas.width=710;barkAtlas.height=108;
  const atlas=barkAtlas.getContext('2d');
  for(const [a,b] of [[0,296],[296,428],[428,710]])
   atlas.drawImage(raw,a,0,b-a,108,logFit(a),0,logFit(b)-logFit(a),108);
  coolBark=lightOnBark("#3e3962");warmBark=lightOnBark("#f88f50");
 }
 if(barkAtlas){
  c.drawImage(barkAtlas,0,0);
  if(dark||dusk){
   c.globalAlpha=.085*dusk;c.drawImage(warmBark,0,0);c.globalAlpha=.145*dark;
   c.drawImage(coolBark,0,0);
  }
 }else{
  c.clip(logEdge);
  const g=c.createLinearGradient(0,13,0,98);
  g.addColorStop(0,'#ffdf9e');g.addColorStop(.43,'#df9958');g.addColorStop(1,'#875034');
  c.fillStyle=g;c.fillRect(0,0,710,108);
 }
 c.restore();
}
function setBase(){
 base=new Body(logProfile[0],210,FLOOR,{static:true});
 if(bodies.length)bodies[0]=base;else bodies=[base];setRamps();
}
function setRamps(){
 ramps=[];if(!guardActive)return;
 // Actual static inclined colliders form a shallow bowl. Their inner tips
 // meet the base at floor height; there is no invisible wall above them.
 const edge=210-params.platform/2,span=Math.min(62,edge-11),rise=49;
 const depth=gauge*Math.hypot(span+3,rise)/(span+3);
 const left=[[edge-span,FLOOR-rise],[edge+3,FLOOR],[edge+3,FLOOR+depth],[edge-span,FLOOR-rise+depth]];
 const right=left.map(([x,y])=>[W-x,y]).reverse();
 for(let poly of [left,right])ramps.push(new Body(poly,0,0,{static:true}));
}
function chooseReward(key){
 if(!netAct())return;if(!netApplying&&key!=='guard')returnTop();
 if(netRemote()){if(goalCount||!usableRewards().includes(key)||terminal()||phase!=='aim')return;rewardMenuOpen=false;emitCommand('reward',{key});updatePowers();return;}
 if(goalCount||!usableRewards().includes(key)||terminal()||phase!=='aim')return;
 rewardMenuOpen=false;
 if(key==='guard'){
  if(guardActive||!spendReward(key))return;if(free)undo=checkpoint;
  placingReward=null;guardActive=true;setRamps();beginPowerAction();sound('land');
  effects.push({kind:'guard',x:210,y:FLOOR,t:0,particles:[]});
  message('底座兩側已展開','guard');updateUI();return;
 }
 if(phase!=='aim')return;
 if(placingReward===key){placingReward=null;angle=pickupPose();aim=210;message('已收回事件卡，未消耗');updateUI();return;}
 powerMode=null;directPaw=false;pawTarget=null;hoverBody=null;placingReward=key;angle=0;aim=210;
 message('調整落點與角度，再按放下','guard');updateUI();
}
function useGuard(){
 if(!netAct())return;
 if(terminal()||goalCount)return;
 if(placingReward){chooseReward(placingReward);return;}
 const ready=usableRewards().filter(k=>phase==='aim');
 if(!ready.length)return;
 if(powerMode)cancelPower();rewardMenuOpen=!rewardMenuOpen;updatePowers();
}
function placePawControls(){
 if(browsing()||powerMode!=='paw'||!pawTarget||directPaw)return;
 const stage=canvas.parentElement.getBoundingClientRect(),r=canvas.getBoundingClientRect(),sx=r.width/W,sy=r.height/(H+extra);
 const margin=24,offset=26,cy=clamp(r.top-stage.top+(pawTarget.y-lens()+extra)*sy,margin,stage.height-margin);
 const lx=clamp(r.left-stage.left+pawTarget.minX*sx-offset,margin,stage.width-margin);
 const rx=clamp(r.left-stage.left+pawTarget.maxX*sx+offset,margin,stage.width-margin);
 for(let [id,x] of [['pawLeft',lx],['pawRight',rx]]){const e=$(id);e.style.left=x.toFixed(1)+'px';e.style.top=cy.toFixed(1)+'px';}
}
function updateUI(){
 $('score').textContent=score;$('turn').textContent=players===1?'單人挑戰':'玩家 '+(player+1)+' 的回合';$('turn').style.color=players===1?'':palette[player];
 const piece=activePiece();$('pieceName').textContent=piece.name;$('pieceName').style.fontSize=piece.kind==='cake'?'13.6px':'';refreshPreview();
 pc.clearRect(0,0,190,164);art(pc,piece,95,83,0,false,['plank','arch','cross'].includes(placingReward)?.86:placingReward?1.1:1.65);
 $('drop').textContent=placingReward==='gel'?'放下球':placingReward?'放下木板':'放下！';
 for(let b of document.querySelectorAll('[data-n]')){let active=+b.dataset.n===players;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));}
 for(let id of ['left','right','ccw','cw','drop'])$(id).disabled=phase!=='aim'||!!powerMode||goalCount>0;
 updatePowers();updateGoalUI();updateLives();updateAngle();
 $('pick').disabled=phase!=='aim'||!!powerMode||goalCount>0;$('backstep').disabled=!undo;
 $('stats').hidden=$('lives').hidden=free;$('backstep').hidden=!free;
 if(free)$('turn').textContent='自由練習場';netDisable();

}
function message(s,kind=''){if($('notice').textContent!==s)$('notice').textContent=s;if($('notice').className!=='notice '+kind)$('notice').className='notice '+kind;}
function updatePowers(){
 const can=!lossPending&&!terminal()&&bodies.length>1&&(free||clock>0);
 $('ice').disabled=!can||liveObjectCount()<2;
 $('blast').disabled=!can;$('paw').disabled=!can;
 for(let id of ['ice','blast','paw']){const active=powerMode===id&&!directPaw;$(id).classList.toggle('active',active);$(id).setAttribute('aria-pressed',String(active));}
 $('iceLabel').textContent=powerMode==='ice'?'取消選擇':'黏合上下物件';
 $('blastLabel').textContent=powerMode==='blast'?'取消選擇':'點選物件';
 $('pawLabel').textContent=powerMode==='paw'?'完成微調':'反覆輕推';
 $('pawControls').hidden=powerMode!=='paw'||!pawTarget||directPaw;placePawControls();
 const owned=ownedRewards(),ready=usableRewards().filter(k=>phase==='aim'&&!goalCount),key=placingReward||owned[0],upcoming=milestones().find(([k,n])=>!earned.has(n));
 $('guard').disabled=terminal()||(!placingReward&&!ready.length)||goalCount>0;
 if(!ready.length||terminal()||goalCount)rewardMenuOpen=false;
 $('guard').classList.toggle('waiting',!key);$('guard').dataset.free=String(free);
 $('guardLabel').textContent=placingReward?'↶':free?'':owned.length?'×'+owned.length:successfulDrops<5?successfulDrops+'/5':upcoming?cardDrops+'/'+upcoming[1]:'';
 $('guard').setAttribute('aria-label',placingReward?'收回事件卡':free?'事件卡，無限使用':'事件卡，持有 '+owned.length+' 張');
 $('guard').classList.toggle('active',!!placingReward||rewardMenuOpen);$('powerbar').classList.add('has-guard');
 $('guard').setAttribute('aria-expanded',String(rewardMenuOpen));
 $('rewardOptions').hidden=$('rewardDismiss').hidden=!rewardMenuOpen;
 $('play').classList.toggle('reward-open',rewardMenuOpen);
 for(let k of Object.keys(rewardMeta)){const e=$('reward-'+k),count=ready.filter(v=>v===k).length;e.hidden=!count;e.querySelector('small').textContent=!free&&count>1?'×'+count:'';e.style.setProperty('--card-order',String(Object.keys(rewardMeta).indexOf(k)));}
 $('rewardStatus').textContent=rewards.map(k=>rewardMeta[k].icon).join('  ');
 $('rewardStatus').hidden=!$('rewardStatus').textContent;
 canvas.parentElement.dataset.target=String(!!powerMode);netDisable();
}
function cancelPower(){clearStackTaps();stopHold();if(directPaw){stopGestureTimers();if(netRemote())bridge()?.stopNudge?.(pawTarget?._nid)}directPaw=false;powerMode=null;pawTarget=null;hoverBody=null;powerHint='';hintTime=0;updateUI();}
function powerMessage(){
 if(directPaw)return '左右滑動挪移，放開即解除';
 if(powerHint&&hintTime>0)return powerHint;
 return powerMode==='ice'?'點擊上方物件，冰封與下方的接觸處':powerMode==='blast'?'點擊要爆破的物件':pawTarget?'已選 '+pawTarget.type.name+'，輕點物件、空白或挪移結束':'點擊要輕推的物件';
}
function choosePower(mode,direct=false){
 if(!netAct())return;
 lastAimTap=null;clearStackTaps();
 if(lossPending||terminal()||!free&&clock<=0||bodies.length<2||mode==='ice'&&liveObjectCount()<2)return;
 stopHold();if(powerMode===mode){cancelPower();message('已完成微調／取消選擇');return;}
 placingReward=null;rewardMenuOpen=false;powerMode=mode;directPaw=direct;pawTarget=null;hoverBody=null;powerHint='';hintTime=0;dragging=false;
 message(powerMessage(),mode==='ice'?'ice':mode==='paw'?'paw':'target');updateUI();
}
function beginPowerAction(keepEagle=false){
 if(!keepEagle)flyAway();if(phase==='aim'){lastPlayer=player;phase='resolve';}
 stableTime=0;pendingTime=0;contactAge=0;impact=true;powerMode=null;directPaw=false;pawTarget=null;hoverBody=null;powerHint='';hintTime=0;
}
function useIce(){choosePower('ice');}
function useBlast(){choosePower('blast');}
function usePaw(){choosePower('paw');}
// Structural joints make one wooden piece. Only ice bonds count as a freeze.
function woodParts(b){
 return b.structureId&&b.group?b.group.parts.filter(p=>p.structureId===b.structureId):[b];
}
function unfrozen(b){
 return !b.group||!bonds.some(pair=>pair.some(p=>rootOf(p)===rootOf(b)));
}
function canPair(a,b){
 return a&&b&&!a.static&&!b.static&&rootOf(a)!==rootOf(b)&&bodies.includes(a)&&bodies.includes(b)&&unfrozen(a)&&unfrozen(b)&&woodParts(a).some(p=>near(p,b,.85));
}
function iceSupport(b){
 const candidates=[];
 for(const p of woodParts(b))for(const o of bodies.slice(1)){
  if(p.static||o.static||rootOf(o)===rootOf(p)||o.y<=p.y+3)continue;
  const wood=p.structureId||o.structureId;
  if(free&&(!unfrozen(p)||!unfrozen(o)))continue;
  if(!near(p,o,(free||wood) ? .85 : 5))continue;
  candidates.push({o,d:Math.hypot(o.x-b.x,o.y-b.y)});
 }
 candidates.sort((x,y)=>x.d-y.d);
 return candidates[0]?.o||null;
}
function weld(b,selected=null){
 if(!netAct()||powerMode!=='ice'||!b||terminal()||(!free&&clock<=0))return;
 if(netRemote()){const lower=selected||iceSupport(b);if(!lower){message('請選與下方物件接觸的物件','ice');return;}emitCommand('ice',{id:b._nid,other:lower._nid,directional:!!selected});cancelPower();return;}
 const lower=selected||iceSupport(b);
 if(free&&lower&&!canPair(b,lower)){powerHint="只能冰封兩個尚未冰封的接觸物件";hintTime=1.5;message(powerHint,"ice");return;}
 if(!lower){powerHint='請選與下方物件接觸的物件';hintTime=1.5;message(powerHint,'ice');return;}
 const upperRoot=rootOf(b),lowerRoot=rootOf(lower);
 const parts=[...(upperRoot.parts||[b]),...(lowerRoot.parts||[lower])];
 if(free)undo=checkpoint;bonds.push([b,lower]);joinGroup(parts);
 // Freezing an eagle's intended perch changes the outcome, not the arrival.
 // Continue the visit only when this ice operation includes its target.
 const target=isEagle(bird)&&bird.mode!=='leave'&&bird.id?bodies.find(o=>o._nid===bird.id):null;
 const keepEagle=!!(target&&target.type.kind!=='cat'&&rootOf(target)===rootOf(b)&&!unfrozen(target));
 beginPowerAction(keepEagle);
 effects.push({kind:'ice',x:(b.x+lower.x)/2,y:(b.y+lower.y)/2,t:0,particles:[]});
 sound('land');message('冰封成功！兩個物件已黏合','ice');updateUI();
}
// Two independent ice structures can fuse only after genuinely touching while
// nearly at rest. The bond graph is also used by explosion and checkpoints.
const AUTO_ICE_HOLD=.28, ICE_CONTACT_SLOP=.85;
function fuseAdjacentIce(dt,contacts,support){
 const frozenRoots=[...new Set(bonds.flatMap(([a,b])=>[rootOf(a),rootOf(b)]))];
 if(frozenRoots.length<2){iceContactTime.clear();return false;}
 const next=new Map(),contactPairs=new Map();let merged=false;
 for(const c of contacts){
  const a=rootOf(c.a),b=rootOf(c.b);
  if(!frozenRoots.includes(a)||!frozenRoots.includes(b)||a===b)continue;
  if(!contactPairs.has(a))contactPairs.set(a,new Map());
  contactPairs.get(a).set(b,[c.a,c.b]);
 }
 const ready=b=>support.has(b)&&Math.hypot(b.vx,b.vy)<22&&Math.abs(b.w)<.3;
 const consumed=new Set();
 for(let i=0;i<frozenRoots.length;i++){
  const a=frozenRoots[i];if(consumed.has(a))continue;
  for(let j=i+1;j<frozenRoots.length;j++){
   const b=frozenRoots[j];if(consumed.has(a)||consumed.has(b))continue;
   if(powerMode==='paw'&&pawTarget&&(rootOf(pawTarget)===a||rootOf(pawTarget)===b))continue;
   // Do not weld a flying or intentionally pushed pair; both groups must be supported.
   if(!a.parts?.every(ready)||!b.parts?.every(ready))continue;
   const previous=iceContactTime.get(a)?.get(b)||iceContactTime.get(b)?.get(a);
   const actual=contactPairs.get(a)?.get(b)||contactPairs.get(b)?.get(a);
   let pair=actual||(previous&&near(previous.pair[0],previous.pair[1],ICE_CONTACT_SLOP)?previous.pair:null);
   // SAT reports no penetration on two exactly touching faces. A sub-pixel
   // contact tolerance covers that case without pulling separated groups together.
   if(!pair){outer:for(const u of a.parts)for(const v of b.parts)if(near(u,v,ICE_CONTACT_SLOP)){pair=[u,v];break outer;}}
   if(!pair)continue;
   if(Math.hypot(pair[0].vx-pair[1].vx,pair[0].vy-pair[1].vy)>16)continue;
   const time=(previous?.time||0)+dt;
   if(time>=AUTO_ICE_HOLD){
    bonds.push(pair);joinGroup([...a.parts,...b.parts]);consumed.add(a);consumed.add(b);merged=true;
    const [u,v]=pair;effects.push({kind:'ice',x:(u.x+v.x)/2,y:(u.y+v.y)/2,t:0,particles:[]});break;
   }
   if(!next.has(a))next.set(a,new Map());
   next.get(a).set(b,{time,pair});
  }
 }
 iceContactTime=next;
 return merged;
}
function selectPaw(b){if(free)undo=checkpoint;if(powerMode!=='paw'||!b)return;pawTarget=b;powerHint='';hintTime=0;message(powerMessage(),'paw');updatePowers();}
// A link records an actual compression. Proximity and tangential speed alone
// are insufficient. Only the physics owner decides and emits one cue per link.
let compression=new Map();
const gelMotion=new Map();
function bondGel(ball,o,angle){
 const a=rootOf(ball),b=rootOf(o);
 if(a===b||a.static&&b.static)return false;
 // For gel cues the last event field carries the pressing body's network ID.
 // A falling ball still lands on its own lower contact exactly as before.
 const incoming=dropBody&&rootOf(dropBody);
 const pressing=Math.sin(angle)<-.48&&!b.static&&o!==base&&!logRelief.includes(o)&&!ramps.includes(o)&&
   (a.static||lastSupport.has(ball)||b===incoming);
 if(o===base||logRelief.includes(o)||ramps.includes(o)){
  ball.type=pinnedGel;ball.static=true;ball.vx=ball.vy=ball.w=ball.invMass=ball.invI=0;
  if(a.parts)joinGroup(a.parts);
 }else{
  structureLinks.push([ball,o]);
  joinGroup([...(a.parts||[ball]),...(b.parts||[o])]);
 }
 sound('gel',angle,idOf(ball),pressing?idOf(o):0);return true;
}
function compressGels(contacts,dt){
 const next=new Map();let changed=false;
 for(const c of contacts){
  const sign=c.a.type?.kind==='gel'?1:c.b.type?.kind==='gel'?-1:0;
  if(!sign)continue;
  const ball=sign===1?c.a:c.b,o=sign===1?c.b:c.a;
  if(o.type?.kind==='stone'||rootOf(o)===rootOf(ball))continue;
  const impulse=c.points.reduce((s,p)=>s+p.jn,0);
  const hit=c.approach>=68&&impulse>=2.4;
  // A sustained compressive force of roughly half a block's weight.
  const load=impulse/(dt*params.gravity);
  let age=compression.get(ball)?.get(o)||0;
  age=load>=.42?age+dt:Math.max(0,age-2*dt);
  if(hit||age>=.10){
   if(bondGel(ball,o,Math.atan2(sign*c.n.y,sign*c.n.x)))changed=true;
  }else if(age){
   if(!next.has(ball))next.set(ball,new Map());
   next.get(ball).set(o,age);
  }
 }
 compression=next;return changed;
}
function gelFaces(b){
 const faces=[];
 if(b.type.pinned)faces.push(...[base,...logRelief,...ramps].filter(p=>near(b,p,1.6)));
 for(const [a,o] of structureLinks)if(a===b||o===b)faces.push(a===b?o:a);
 return faces;
}
function slideGel(b,dir,strength,repeat){
 const faces=gelFaces(b);
 if(!faces.length)return false;
 if(bonds.some(pair=>pair.includes(b)))return true;
 const x=b.x,y=b.y,delta=dir*(repeat?clamp(strength*.019,.35,1.15):.9);
 const tolerance=faces.map(p=>Math.max(1.2,(NekoPhysics.collide(b,p)?.depth||0)+.015));
 // Permit shear along any linked face while maintaining every joint.
 for(const dy of [0,-.3,.3,-.65,.65,-1,1]){
  b.x=x+delta;b.y=y+dy;b.update();
  if(faces.some((p,i)=>!near(b,p,.55)||(NekoPhysics.collide(b,p)?.depth||0)>tolerance[i]))continue;
  if([...bodies,...logRelief,...ramps].some(o=>o!==b&&!faces.includes(o)&&(NekoPhysics.collide(b,o)?.depth||0)>.65))continue;
  if(b.group)joinGroup(b.group.parts);
  gelMotion.set(idOf(b),{at:performance.now(),pull:dir});return true;
 }
 b.x=x;b.y=y;b.update();return true;
}
const squishAt=t=>.31*Math.sin(1.65*Math.PI*t)*(1-t)**1.4;
const pressedArt=new Map();
function prepareGelFrame(now){
 pressedArt.clear();
 for(const [id,fx] of gelMotion){
  const t=(now-fx.at)/255;
  if(t>=1){gelMotion.delete(id);continue}
  if(!fx.press)continue;
  const upper=bodies.find(v=>v._nid===fx.press),ball=bodies.find(v=>v._nid===id);
  if(!upper||!ball||rootOf(upper)!==rootOf(ball))continue;
  const key=upper.structureId||upper;
  const shift=-squishAt(t)*31;
  if(!pressedArt.has(key)||Math.abs(shift)>Math.abs(pressedArt.get(key).shift))
   pressedArt.set(key,{shift,x:Math.cos(fx.axis)*shift,y:Math.sin(fx.axis)*shift});
 }
}
function drawSticky(b,now){
 const fx=gelMotion.get(b._nid),t=fx?(now-fx.at)/255:1;
 if(fx&&t>=1)gelMotion.delete(b._nid);
 ctx.save();ctx.translate(b.x,b.y);
 if(t<1&&fx.pull){
  const shear=fx.pull*.12*Math.cos(t*5)*(1-t)**2;
  ctx.transform(1,shear*.24,shear,1,0,0);
 }else if(t<1){
  const q=squishAt(t);
  // Hold the opposite (lower) face fixed on a press from above.
  ctx.rotate(fx.axis);ctx.translate(q*(fx.press?-15.5:13),0);ctx.scale(1-q,1+.72*q);ctx.rotate(-fx.axis);
 }
 // Flatten the contact patch against the nearest edge, not the remote
 // object's center. Two opposite surfaces give two independent patches.
 for(const o of gelFaces(b)){
  let dist=Infinity,angle=0;
  o.verts.forEach((v,i)=>{
   const w=o.verts[(i+1)%o.verts.length],dx=w.x-v.x,dy=w.y-v.y;
   const u=clamp(((b.x-v.x)*dx+(b.y-v.y)*dy)/(dx*dx+dy*dy||1),0,1);
   const x=v.x+dx*u-b.x,y=v.y+dy*u-b.y,d=Math.hypot(x,y);
   if(d<dist){dist=d;angle=Math.atan2(y,x)}
  });
  ctx.rotate(angle);ctx.scale(1,1.045);ctx.beginPath();ctx.rect(-40,-40,40+clamp(dist,11,16.7),80);ctx.clip();ctx.rotate(-angle);
 }
 art(ctx,b.type,0,0,b.angle);ctx.restore();
}
// Hold only tiny resting poses in screen art. The board stays one rigid
// drawing. No physics, network state, contact or hit-test ever uses this pose.
const quietPoses=new WeakMap();
function boardPose(b){
 const token=b.structureId,g=b.group;
 if(!token||!g)return b;
 const p=g.parts[0];
 if(!lastSupport.has(p)||rocking||pawTarget?.structureId===token||
    Math.hypot(p.vx,p.vy)>=4||Math.abs(p.w)>=.038||!g.parts.every(o=>o.structureId===token)){
  quietPoses.delete(token);return b;
 }
 let pose=quietPoses.get(token);
 // The reference part can be off screen. Update by its real pose rather
 // than by which component was painted first, even on a remote observer.
 if(!pose||pose.ref!==p){pose={ref:p,x:p.x,y:p.y,angle:p.angle};quietPoses.set(token,pose)}
 if(pose.rx!==p.x||pose.ry!==p.y||pose.ra!==p.angle){
  pose.rx=p.x;pose.ry=p.y;pose.ra=p.angle;
  const delta=Math.hypot(pose.x-p.x,pose.y-p.y)+90*Math.abs(pose.angle-p.angle);
  const k=clamp((delta-.105)/.55,0,1);
  pose.x+=k*(p.x-pose.x);pose.y+=k*(p.y-pose.y);pose.angle+=k*(p.angle-pose.angle);
 }
 const a=quietPoses.get(token),r=a.angle-p.angle,c=Math.cos(r),s=Math.sin(r);
 return {x:a.x+c*(b.x-p.x)-s*(b.y-p.y),y:a.y+s*(b.x-p.x)+c*(b.y-p.y),angle:b.angle+r};
}
function pushPaw(dir,strength=9,repeat=false){
 if(!netAct())return;
 if(powerMode!=='paw'||!pawTarget||terminal()||!bodies.includes(pawTarget)||(!free&&clock<=0))return;
 const b=pawTarget;
 if(netRemote()){emitCommand('paw',{id:b._nid,dir,strength,repeat});return;}
 flyAway();if(phase==='aim'){lastPlayer=player;phase='resolve';}
 stableTime=0;pendingTime=0;contactAge=0;impact=true;
 if(b.type.kind==='gel'&&slideGel(b,dir,strength,repeat))return;
 if(rootOf(b).static)return;
 if(repeat){
  // Drive the rigid assembly at its center of mass instead of losing the
  // held-input impulse in the selected piece's mass ratio and added spin.
  // Collisions and friction still act every simulation step; no teleporting.
  const root=rootOf(b);
  root.vx+=dir*Math.max(0,strength-dir*root.vx);
 }else kick(b,dir*strength,0,-dir*.055*strength/38);
 if(!repeat){effects.push({kind:'paw',x:b.x,y:b.y,t:0,dir,particles:[]});sound('drop');message('挪移輕推！可繼續微調','paw');updateUI();}
}
function breakBonds(dead){
 iceContactTime.clear();
 const deadSet=new Set(dead),roots=[...new Set(dead.map(rootOf))];
 bonds=bonds.filter(([a,c])=>!deadSet.has(a)&&!deadSet.has(c));
 structureLinks=structureLinks.filter(([a,c])=>!deadSet.has(a)&&!deadSet.has(c));
 const links=[...bonds,...structureLinks];
 for(let r of roots){
  const unseen=new Set((r.parts||[r]).filter(o=>!deadSet.has(o)));
  while(unseen.size){const first=unseen.values().next().value,part=[first];unseen.delete(first);for(let i=0;i<part.length;i++)for(let [a,c] of links){let other=a===part[i]?c:c===part[i]?a:null;if(other&&unseen.delete(other))part.push(other);}joinGroup(part);}
 }
 for(let b of dead)b.group=null;
}
function restart(){
 if(netMode&&!netApplying){if(netHost()&&bridge()?.available())bridge().restart();return;}
 resetTower(false,netMode||free?0:localTestStage);
}
function resetTower(advance,start=0){
 resetShot();
 if(playing)unlockAudio();
 resetWildlife();
 const oldLives=lives.slice(),oldPlayer=player,oldRewards=rewards.slice(),oldEarned=new Set(earned),oldCardDrops=cardDrops;
 clearGesture();undo=null;landingFx.clear();gelMotion.clear();compression.clear();resetBrowse();newTurn();
 stageIndex=advance?stageIndex+1:start;challengeKind='main';stageQualified=false;goalHeight=stageHeight(stageIndex);selectedGoal=500;
 stopHold();score=0;successfulDrops=0;lives=advance?(oldLives.some(Boolean)?oldLives:oldLives.map(()=>1)):Array(players).fill(players===1?3:1);goalReached=false;clearCountdown();goalProgress=0;clearedGoals=0;checkpoint=null;lastSupport=new Set();guardActive=false;ramps=[];earned=advance?oldEarned:new Set();rewards=advance?oldRewards.filter(k=>k!=='guard'):[];cardDrops=advance?oldCardDrops:0;placingReward=null;structureLinks=[];dropIsBonus=false;rewardMenuOpen=false;fastMilestones=$('fastMilestones').checked;player=advance?oldPlayer:0;lastPlayer=player;angle=0;aim=210;phase='aim';camera=0;resetView();skyTime=0;pendingTime=0;stableTime=0;overTime=0;acc=0;bag=[];bodies=[];setBase();stones=newGravel();lossPending=false;quietSample=null;
 powerMode=null;directPaw=false;pawTarget=null;bonds=[];iceContactTime.clear();powerHint='';hintTime=0;hoverBody=null;impact=false;contactSoundPlayed=false;rocking=false;timeScale=1;effects=[];contactAge=10;dropBody=null;dragging=false;
 nowPiece=pieces[0];nextPiece=randPiece();$('gameOver').hidden=true;$('lifeReward').hidden=true;$('rescueChoices').dataset.netKey='';message('選好落點，開始疊！');updateUI();saveCheckpoint();if(playing)preloader.kick();
}
function aimX(x){if(!netAct())return;if(!netApplying)returnTop();lastAimTap=null;if(phase==='aim'&&!powerMode&&!goalCount){aim=clamp(x,50,370);if(netRemote())emitCommand('aim',{x:aim,a:angle});}}
function updateAngle(){const deg=Math.round(angle*180/Math.PI),value=((deg%360+360)%360)+'°';if($('angleReadout').textContent!==value)$('angleReadout').textContent=value;}
function rotate(v,continuous=false){if(!netAct())return;if(!netApplying)returnTop();lastAimTap=null;if(phase==='aim'&&!powerMode&&!goalCount){angle=(continuous?angle+v*Math.PI/180:(Math.round(angle*180/Math.PI)+v)*Math.PI/180);updateAngle();if(netRemote())emitCommand('aim',{x:aim,a:angle});}}
function snapAngle(){if(!netAct()||phase!=='aim'||powerMode||goalCount)return;const n=Math.round(angle*180/Math.PI),q=Math.round(n/90)*90;angle=(Math.abs(n-q)<=2?q:n)*Math.PI/180;updateAngle();if(netRemote())emitCommand('aim',{x:aim,a:angle});}
const dropPartCount=()=> (compound[placingReward]||souvenirAssemblies[activePiece().kind])?.length||1;
function drop(){
 if(!netAct())return;
 if(!netApplying&&phase==='aim'&&!powerMode&&!goalCount&&returnTop(true)){stopHold();clearGesture();return;}
 lastAimTap=null;clearStackTaps();
 if(phase!=='aim'||powerMode||goalCount)return;
 if(netRemote()){emitCommand('drop',{x:aim,a:angle});return;}
 if(netMode&&(bodies.length>=161||bodies.length+dropPartCount()>164)){message('本局已達測試容量上限，請重新開始','guard');return;}
 unlockAudio();stopHold();if(free)undo=checkpoint;
 lastPlayer=player;const y=pointY(),piece=activePiece(),reward=placingReward;
 dropIsBonus=!!reward;
 if(reward&&!spendReward(reward))return;flyAway();
 const assembly=compound[reward]||souvenirAssemblies[piece.kind];
 if(assembly){
  const token={},parts=assembly.map(([type,dx,dy])=>new Body(type.poly,aim+Math.cos(angle)*dx-Math.sin(angle)*dy,y+Math.sin(angle)*dx+Math.cos(angle)*dy,{angle,type,density:type.density}));
  for(let b of parts){b.structureId=token;b.counted=false;b.bonus=!!reward;}
  for(let i=1;i<parts.length;i++)structureLinks.push([parts[0],parts[i]]);joinGroup(parts);bodies.push(...parts);dropBody=parts[0];
 }else{
  dropBody=pieceBody(piece,aim,y,angle);
  dropBody.counted=false;dropBody.bonus=!!reward;bodies.push(dropBody);
 }
 placingReward=null;rewardMenuOpen=false;phase='fall';resetView();pendingTime=0;stableTime=0;impact=false;contactSoundPlayed=false;contactAge=10;rocking=false;
 message('小心平衡…');updateUI();
}
// Display a repeatable pickup pose *before* the user aims. No movement or
// spin is added on release. Training, the opening piece and tools stay level.
const pickupDegrees=[3,3,-5,0,-5,0,0,0,-4,-4,3,-5,-5];
function pickupPose(){return free||!score?0:(pickupDegrees[pieces.indexOf(nowPiece)]||0)*Math.PI/180}
function next(){
 if(dropIsBonus){dropIsBonus=false;dropBody=null;phase='aim';angle=pickupPose();aim=210;impact=false;rocking=false;stableTime=0;message('事件卡穩住了！繼續這一回合','guard');updateUI();saveCheckpoint();return;}
 if(dropBody&&!dropBody.counted){dropBody.counted=true;score++;successfulDrops++;cardDrops++;}
 const hits=awardMilestones();rewardMenuOpen=false;
 if(!free&&players===1&&!fastMilestones&&score>best){best=score;try{localStorage.setItem('neko-090-best',String(best));}catch{}}
 player=(player+1)%players;newTurn();nowPiece=nextPiece;nextPiece=randPiece();dropBody=null;phase='aim';angle=pickupPose();aim=210;impact=false;rocking=false;stableTime=0;
 if(hits.length)message((players===1?'你':'全隊')+'獲得'+hits.map(k=>rewardMeta[k].icon).join('  ')+'！','guard');else message(players===1?'穩住了！ 繼續疊':'穩住了！ 換下一位');updateUI();saveCheckpoint();
}
function updateLives(){
 const portrait=$('turnAvatar');portrait.hidden=free||players===1;if(!portrait.hidden&&portrait.getAttribute('src')!==avatarSrc(player)){portrait.src=avatarSrc(player);portrait.animate([{opacity:.45},{opacity:1}],{duration:180});}
 $('lives').innerHTML=lives.map((v,i)=>'<span class="life-unit '+(v?'':'spent')+'" style="--player:'+palette[i]+'" aria-label="'+(players===1?'救援':(i+1)+'號玩家救援')+' '+v+' 次">'+''+'<b>♥</b><span>×'+v+'</span></span>').filter((_,i)=>players===1||i===player).join('');

}
function updateGoalUI(){
 $('progress').textContent=goalProgress;$('goalFill').style.width=goalProgress+'%';$('goalFill').parentElement.setAttribute('aria-valuenow',goalProgress);
 $('goalText').textContent=goalReached?goalName()+' · 通關':goalName();
}
function saveCheckpoint(){
 if(phase!=='aim')return;
 const list=bodies.slice(1),index=b=>list.indexOf(b),ids=new Map();
 checkpoint={gravel:stonesState(),pieces:list.map(b=>{if(b.structureId&&!ids.has(b.structureId))ids.set(b.structureId,ids.size);return {type:b.type,x:b.x,y:b.y,angle:b.angle,counted:b.counted,bonus:b.bonus,structure:b.structureId?ids.get(b.structureId):null};}),bonds:bonds.map(pair=>pair.map(index)),links:structureLinks.map(pair=>pair.map(index)),guardActive,score,successfulDrops,cardDrops,earned:[...earned],rewards:rewards.slice(),player,nowPiece,nextPiece,bag:bag.slice(),camera};
}
function restoreCheckpoint(){resetShot();resetLens();gelMotion.clear();compression.clear();
 bird=null;visitorHit=null;birdWait=32;eagleHigh=false;
 if(!checkpoint)return;iceContactTime.clear();const c=checkpoint;
 loadStones(c.gravel);guardActive=c.guardActive;bodies=[];setBase();const ids=new Map();
 for(const p of c.pieces){const b=pieceBody(p.type,p.x,p.y,p.angle);b.counted=p.counted;b.bonus=p.bonus;if(p.structure!==null){if(!ids.has(p.structure))ids.set(p.structure,{});b.structureId=ids.get(p.structure);}bodies.push(b);}
 const list=bodies.slice(1);bonds=c.bonds.map(pair=>pair.map(i=>list[i])).filter(pair=>pair.every(Boolean));structureLinks=c.links.map(pair=>pair.map(i=>list[i])).filter(pair=>pair.every(Boolean));const links=[...bonds,...structureLinks],unseen=new Set(list);
 while(unseen.size){const a=unseen.values().next().value,part=[a];unseen.delete(a);for(let i=0;i<part.length;i++)for(const [b,d] of links){const other=b===part[i]?d:d===part[i]?b:null;if(other&&unseen.delete(other))part.push(other);}joinGroup(part);}
 score=c.score;successfulDrops=c.successfulDrops;cardDrops=c.cardDrops;earned=new Set(c.earned);rewards=c.rewards.slice();player=c.player;nowPiece=c.nowPiece;nextPiece=c.nextPiece;bag=c.bag.slice();camera=c.camera;resetView();
}
function resumeShot(from){
 if(from==null||Math.abs(from-camera)<.4)return;
 fallShot={y:from,speed:0,target:from,quiet:0,ending:0};
}
function failedPlayer(){return Number.isInteger(lastPlayer)&&lastPlayer>=0&&lastPlayer<players?lastPlayer:player;}
function rescueAllowed(i){
 return phase==='over'&&!stageQualified&&challengeKind==='main'&&Number.isInteger(i)&&i>=0&&i<players&&lives[i]>0&&(i===failedPlayer()||!lives[failedPlayer()]);
}
function rescue(i){
 if(!rescueAllowed(i))return false;
 if(netMode&&!netApplying){if(!bridge()?.canRescue(i))return;if(netRemote()){emitCommand('rescue',{i});return;}}stopHold();const from=fallShot?.y;resetShot();iceContactTime.clear();lives[i]--;sound('rescue');
 const kept=bodies.slice(1).filter(b=>lastSupport.has(b)&&b.maxY<=FLOOR+20),dead=bodies.slice(1).filter(b=>!kept.includes(b));
 const canKeep=kept.length>0&&kept.every(b=>Math.hypot(b.vx,b.vy)<22&&Math.abs(b.w)<.45)&&kept.every(b=>!b.structureId||!dead.some(d=>d.structureId===b.structureId));
 if(canKeep){
  breakBonds(dead);bodies=[base,...kept];score=kept.filter(b=>b.counted).length;
  if(dropBody&&kept.includes(dropBody)&&!dropBody.counted&&!dropIsBonus){dropBody.counted=true;score++;successfulDrops++;cardDrops++;awardMilestones();player=(player+1)%players;nowPiece=nextPiece;nextPiece=randPiece();}
 }else restoreCheckpoint();
 phase='aim';newTurn();dropBody=null;dropIsBonus=false;powerMode=null;directPaw=false;pawTarget=null;hoverBody=null;placingReward=null;rewardMenuOpen=false;impact=false;rocking=false;pendingTime=0;stableTime=0;clearCountdown();goalProgress=0;angle=pickupPose();aim=210;resumeShot(from);effects=[];lastSupport=new Set();$('gameOver').hidden=true;message(canKeep?'救援成功！保留穩定的部分':'救援成功！回到上次穩定狀態','guard');updateUI();saveCheckpoint();
}
function lose(){
 if(terminal())return;clearGesture();stopHold();iceContactTime.clear();resetLens();lossPending=true;quietSample=null;phase='resolve';clockRunning=clockWaiting=false;overTime=0;rocking=false;powerMode=null;pawTarget=null;hoverBody=null;placingReward=null;rewardMenuOpen=false;clearCountdown();
 flyAway();message('喵！失去平衡了','danger');updateUI();
}
// Latch a single loss, keep running the normal simulation. Ignore bodies
// only after they have left the visible world. Check actual displacement
// over a rolling quiet interval so tiny solver chatter cannot hold a room.
function settleLoss(dt,support){
 const live=bodies.slice(1).filter(b=>b.minY<=H+3&&b.maxX>=-3&&b.minX<=W+3);
 const mobile=live.some(b=>!support.has(b)||Math.hypot(b.vx,b.vy)>16||Math.abs(b.w)>.38)||
  stones.some(b=>b.minY<H&&b.maxX>0&&b.minX<W&&Math.hypot(b.vx,b.vy)>18);
 if(mobile){quietSample=null;overTime=0;return;}
 if(!quietSample||live.length!==quietSample.size||live.some(b=>{
  const p=quietSample.get(b);
  return !p||Math.hypot(b.x-p.x,b.y-p.y)+Math.abs(b.angle-p.angle)*Math.max(10,(b.maxX-b.minX)*.5)>1.1;
 })){
  quietSample=new Map(live.map(b=>[b,{x:b.x,y:b.y,angle:b.angle}]));overTime=0;
 }
 overTime+=dt;
 if(overTime<.38)return;
 lossPending=false;quietSample=null;phase='over';overTime=0;
 renderEndPanel();updateUI();
}
function headshot(i){return players>1?'<img class="mini-avatar" src="'+avatarSrc(i)+'" alt="玩家 '+(i+1)+'">':'';}
function fillRescues(choices){lives.forEach((v,i)=>{if(v>0||players>1){const b=document.createElement('button');b.innerHTML=headshot(i)+'<span>'+(players===1?'使用救援':'玩家 '+(i+1)+' 救援')+'　♥ ×'+v+'</span>';b.style.setProperty('--player',palette[i]);b.className='rescue-option';b.dataset.player=i;b.disabled=!rescueAllowed(i);b.onclick=()=>rescue(i);choices.append(b);}});}
function showLifeReward(){const node=$('lifeReward');node.hidden=false;node.innerHTML='<div class="reward-head"><strong>♥ +1</strong><span>'+(players===1?'新增一次救援':'全員獲得一次救援')+'</span></div><div class="reward-roster">'+lives.map((n,i)=>'<span class="reward-person" style="color:'+palette[i]+'">'+headshot(i)+'♥ ×'+n+'</span>').join('')+'</div>';}
// This sequence belongs to each screen. Playback and skipping never advance a room.
let finale=false,closingTune=null,cardKey='';
const allClear=()=>phase==='won'&&stageIndex===2&&challengeKind==='main'&&!free;
function cutTune(){
 if(!closingTune)return;
 const {src,g}=closingTune,t=ac.currentTime;
 g.gain.setTargetAtTime(.0001,t,.035);src.stop(t+.18);closingTune=null;
}
function finishJourney(){
 if(!allClear()||browsing())return;
 startReview();finale=true;reviewDuration=4.55;
 $('reviewExit').textContent='看紀念明信片';
 if(unlockAudio()&&clips.finale){
  const src=ac.createBufferSource(),g=ac.createGain();src.buffer=clips.finale;
  g.gain.value=.54;src.connect(g);g.connect(ac.destination);src.start();closingTune={src,g};
 }
}
function souvenir(){
 const el=$('souvenir'),on=allClear();
 el.hidden=$('keepCard').hidden=!on;
 $('gameOver').classList.toggle('journey',on);
 if(!on){cardKey='';return}
 const key=JSON.stringify([cardDrops,score,players,avatars.slice(0,players)]);
 if(cardKey===key)return;
 cardKey=key;$('keepCard').textContent='儲存明信片';
 const faces=Array.from({length:players},(_,i)=>{const img=new Image();img.src=avatarSrc(i);return img});
 const paint=()=>{
  if(key!==cardKey)return;
  const p=el.getContext('2d');p.fillStyle='#fff9e9';p.fillRect(0,0,1080,452);
  const label=(str,x,y,size,col,align='center')=>{p.fillStyle=col;p.textAlign=align;p.font='bold '+size+'px sans-serif';p.fillText(str,x,y)};
  const cols=['#ba684b','#4f7c98','#4b8b72'];
  for(let j=0;j<3;j++){
   const x=19+j*352,w=338;
   p.save();p.beginPath();p.roundRect(x,15,w,296,15);p.clip();
   const sky=p.createLinearGradient(0,15,0,285);
   sky.addColorStop(0,['#94cdda','#9cbee0','#96dbe8'][j]);sky.addColorStop(1,['#ffe3b3','#e7f5ff','#daefde'][j]);
   p.fillStyle=sky;p.fillRect(x,15,w,296);
   const img=destination(j+1);
   if(img.width){
    const [ox,oy,scale]=[[6,25,1.04],[-182,-91,1.25],[0,38,1.04]][j];
    if(j===2){p.drawImage(img,0,500,840,736,x,15,w,296);}
    else{p.translate(x+ox,oy);p.scale(scale,scale);p.drawImage(img,0,0,420,img.height/2);}
   }
   p.restore();
   rect(p,x+12,251,w-24,50,10,'#fff9e9f2');
   label(['京都','白川鄉','上高地'][j],x+w/2,289,37,cols[j]);
   ellipse(p,x+298,53,26,26,'#fff9e9f2');label('0'+(j+1),x+298,64,31,cols[j]);
  }
  p.strokeStyle='#cbad7f';p.lineWidth=3;p.setLineDash([8,9]);p.beginPath();p.moveTo(22,333);p.lineTo(1058,333);p.stroke();p.setLineDash([]);
  const end=1056;
  faces.forEach((f,i)=>{if(f.naturalWidth)p.drawImage(f,end-(players-i)*91,347,90,90)});
  label('貓咪疊疊樂',26,402,46,'#397364','left');
  label('三站制霸  ·  累計 '+cardDrops+' 個',290,401,34,'#906247','left');
 };
 paint();Promise.allSettled([...faces.map(i=>i.decode()),preloader.ensure([tripArt.kyoto,tripArt.snow,tripArt.kamikochi])]).then(paint);
}
$('keepCard').onclick=()=>{
 try{
  const a=document.createElement('a');a.download='貓咪疊疊樂－三站紀念明信片.png';a.href=$('souvenir').toDataURL('image/png');a.click();
 }catch{$('keepCard').textContent='請截圖留念'}
};

function renderEndPanel(){
 if(phase==='over'&&fallShot&&fallShot.ending<=.55)return;
 souvenir();
 const won=phase==='won',qualified=stageQualified,bonus=challengeKind==='bonus',culprit=failedPlayer();
 $('gameOver').hidden=false;$('gameOver').classList.toggle('victory',won);
 $('overTitle').textContent=won?(bonus?'加碼成功！':'第 '+(stageIndex+1)+' 關通過！'):(qualified?'加碼結束':'喵！倒了！');
 $('overText').textContent=won?'成功堆疊 '+score+' 個物件':qualified?'原關卡已通過，救援次數保留，前往下一關。':'成功堆疊 '+score+' 個 · '+(lives.some(Boolean)?players===1?'使用救援，繼續挑戰！':lives[culprit]?'玩家 '+(culprit+1)+' 優先使用自己的救援':'玩家 '+(culprit+1)+' 已無救援，隊友可幫忙':'救援次數已用完');
 if(stageIndex===2){
  if(won)$('overTitle').textContent=bonus?'上高地加碼成功！':'三關全破！';
  if(won&&!bonus)$('overText').textContent='上高地 · '+(players>1?'一起疊起了 ':'疊起了 ')+score+' 個積木';
  else if(qualified)$('overText').textContent='三關已通過，旅程圓滿結束！';
 }
 $('continueGame').textContent=stageIndex>=2?'重新旅行':'前往下一關';
 $('continueGame').hidden=!qualified;$('bonusGame').hidden=!won||bonus||stageIndex>=2;$('winRow').hidden=!won;$('reviewGame').hidden=!won;$('again').hidden=qualified;$('again').textContent='再玩一局';
 const key=JSON.stringify([phase,lives,avatars,stageIndex,challengeKind,culprit,qualified]);const choices=$('rescueChoices');
 if(choices.dataset.netKey!==key){choices.dataset.netKey=key;choices.replaceChildren();if(!won&&!qualified&&!bonus)fillRescues(choices);if(won&&stageIndex<2)showLifeReward();}
 if(!won||stageIndex>=2)$('lifeReward').hidden=true;
}
function celebrate(){
 const layer=document.createElement('div');layer.className='celebrate-layer';canvas.parentElement.append(layer);
 const colors=['#f6bb61','#df6c89','#5eab94','#719bbd','#a984c7'];
 for(let i=0;i<75;i++){const p=document.createElement('i');p.className='confetti';p.style.cssText='left:'+Math.random()*100+'%;top:'+(-5+Math.random()*20)+'%;background:'+colors[i%colors.length];p.style.setProperty('--dx',(Math.random()-.5)*200+'px');p.style.setProperty('--dy',(220+Math.random()*350)+'px');p.style.setProperty('--spin',(Math.random()-.5)*1200+'deg');p.style.animationDelay=Math.random()*.28+'s';layer.append(p);}
 setTimeout(()=>layer.remove(),1900);
}
function win(){resetLens();
 if(terminal()||goalReached)return;clearGesture();goalReached=true;stageQualified=true;clearedGoals++;if(stageIndex<2)lives=lives.map(n=>n+1);clockRunning=clockWaiting=false;phase='won';powerMode=null;placingReward=null;rewardMenuOpen=false;rocking=false;clearCountdown();goalProgress=100;
 renderEndPanel();message(challengeKind==='bonus'?'加碼成功！':'全隊通關！','guard');sound('win');if(stageIndex<2)sound('life');if(allClear()){finishJourney();celebrate();}else celebrate();updateUI();
}
function stageHost(){return !netMode||netHost()&&bridge()?.available();}
function advanceStage(){
 if(!stageHost()||!stageQualified||browsing()||(phase!=='won'&&challengeKind!=='bonus'))return;
 if(stageIndex>=2){panel();restart();return;}
 panel();resetTower(true);message('第 '+(stageIndex+1)+' 關，開始挑戰！','guard');
}
function startBonus(){
 if(!stageHost()||phase!=='won'||!stageQualified||stageIndex>=2||challengeKind!=='main'||browsing())return;
 challengeKind='bonus';goalHeight=stageHeight(stageIndex)+BONUS_HEIGHT;goalReached=false;clearCountdown();goalProgress=0;phase='aim';newTurn();$('gameOver').hidden=true;message('加碼挑戰！成功後每人再獲得一次救援','guard');updateUI();saveCheckpoint();
}
function clearCountdown(){
 const wasActive=goalCount>0;goalHold=0;goalCount=0;
 if(wasActive){$('goalCountdown').hidden=true;$('pick').disabled=phase!=='aim'||!!powerMode;updatePowers();for(let id of ['left','right','ccw','cw','drop'])$(id).disabled=phase!=='aim'||!!powerMode;netDisable();}
 return wasActive;
}
function evaluateGoal(dt,settled,support){
 let h=0;for(const b of bodies.slice(1))if(!b.bonus&&isNormalPiece(b.type)&&support.has(b))h=Math.max(h,FLOOR-b.minY);
 const pct=Math.min(100,Math.floor(100*h/goalHeight));if(pct!==goalProgress){goalProgress=pct;updateGoalUI();}
 const ready=h>=goalHeight&&settled&&bodies.slice(1).every(b=>support.has(b))&&phase==='aim'&&!powerMode&&!placingReward;
 if(!ready){
  if(clearCountdown()&&phase==='aim'&&!powerMode)message('尚未穩定，重新確認…','danger');
  return;
 }
 goalHold+=dt;
 if(goalHold>=3-1e-8){win();return;}
 const count=Math.max(1,Math.ceil(3-goalHold));
 if(count!==goalCount){
  const first=goalCount===0;goalCount=count;$('countNum').textContent=count;$('countNum').animate([{transform:'scale(1.12)'},{transform:'scale(1)'}],{duration:220,easing:'ease-out'});$('goalCountdown').hidden=false;sound('count',count);
  if(first){dragging=false;stopHold();$('pick').disabled=true;updatePowers();for(let id of ['left','right','ccw','cw','drop'])$(id).disabled=true;}
 }
 $('goalCountdown').style.setProperty('--remaining',Math.max(0,1-goalHold/3)*360+'deg');
 message('保持平衡，撐住 3 秒！','guard');
}
function atBody(x,y){
 const worldY=y+lens();
 for(let i=bodies.length-1;i>=1;i--){
  const b=bodies[i];if(x<b.minX||x>b.maxX||worldY<b.minY||worldY>b.maxY)continue;
  let pos=false,neg=false;for(let j=0;j<b.verts.length;j++){const a=b.verts[j],n=b.verts[(j+1)%b.verts.length],cross=(n.x-a.x)*(worldY-a.y)-(n.y-a.y)*(x-a.x);if(cross>0)pos=true;if(cross<0)neg=true;}
  if(!(pos&&neg))return b;
 }
 return null;
}
function detonate(b){
 if(!netAct()||powerMode!=='blast'||!b||terminal()||(b.static&&!b.type?.pinned)||!bodies.includes(b)||(!free&&clock<=0))return;
 if(netRemote()){emitCommand('blast',{id:b._nid});cancelPower();return;}
 flyAway();if(free)undo=checkpoint;const dead=b.structureId?bodies.filter(o=>o.structureId===b.structureId):[b],deadX=b.x,deadY=b.y,wasPending=phase==='fall'&&dead.includes(dropBody);
 for(let o of dead)if(o.counted)score=Math.max(0,score-1);
 breakBonds(dead);bodies=bodies.filter(o=>!dead.includes(o));beginPowerAction();
 const particles=Array.from({length:24},(_,i)=>{let a=i*2*Math.PI/24+Math.random()*.2,v=24+Math.random()*100;return {vx:Math.cos(a)*v,vy:Math.sin(a)*v,r:2+Math.random()*3};});
 effects.push({kind:'blast',x:deadX,y:deadY,t:0,particles});sound('fail');
 for(let o of bodies.slice(1)){const dx=o.x-deadX,dy=o.y-deadY,d=Math.hypot(dx,dy);if(d<95&&d>1){let strength=38*(1-d/95);kick(o,dx/d*strength,dy/d*strength,dx/d*.22);}}
 if(wasPending){dropBody=null;if(!dropIsBonus){if(free){nowPiece=nextPiece;nextPiece=randPiece();}else turnConsumed=true;}dropIsBonus=false;phase='resolve';angle=0;aim=210;}
 message('爆破成功，小心失去支撐！','danger');updateUI();
}
function connected(contacts){
 const supported=new Set([base,...logRelief,...ramps,...bodies.filter(b=>b.type?.pinned).map(rootOf)]);let changed=true;
 while(changed){changed=false;for(let c of contacts){let a=rootOf(c.a),b=rootOf(c.b);if(supported.has(a)&&!supported.has(b)){supported.add(b);changed=true;}else if(supported.has(b)&&!supported.has(a)){supported.add(a);changed=true;}}}
 return new Set(bodies.filter(b=>supported.has(rootOf(b))));
}
// The foot of the support is a visual boundary, never a second platform.
const grassLine=FLOOR+46;
const offSide=b=>{
 if(b.type?.assemblyArt&&b.structureId){
  const group=woodParts(b);
  return group.every(o=>o.maxX<=0)||group.every(o=>o.minX>=W);
 }
 return b.maxX<=0||b.minX>=W;
};
const beyond=b=>b.maxY>=grassLine||(offSide(b)&&b.y>FLOOR);
// A detached visual copy lasts only through the puff. Snapshot all convex
// parts of one board before breaking any links to the surviving tower.
function groundPuff(x,group){
 const p=group[0];
 const parts=p.type.assemblyArt?((pose)=>[[idOf(p),typeId(p.type.assemblyArt),pose.x,pose.y,pose.angle]])(assemblyCenter(p)):group.map(b=>[idOf(b),typeId(b.type),b.x,b.y,b.angle]);
 const vx=clamp(group[0].vx,-160,160),vy=clamp(group[0].vy,0,550);
 effects.push({kind:'poof',x,y:grassLine,t:0,parts,vx,vy});
}
function drawPuff(e){
 const t=e.t;
 if(t>=.53||!e.parts?.length)return;
 const shrink=ease((t-.045)/.24),fade=ease((t-.084)/.189);
 const move=1-Math.exp(-t*17),scale=1-.62*shrink;
 const dx=e.vx*.057*move,dy=Math.min(12,e.vy*.032)*move;
 const ashen=ease((t-.18)/.35),swell=ease(t/.145);
 const fog=[];
 ctx.save();
 ctx.translate(e.x+dx,e.y+dy);
 ctx.scale(scale,scale);ctx.translate(-e.x,-e.y);
 ctx.globalAlpha=1-fade;
 for(const [,id,x,y,a] of e.parts){
  const p=wireTypes[id];if(!p)continue;
  if(fade<1)art(ctx,p,x,y,a);
  const axis=p.woodAngle||0,c=Math.cos(axis),s=Math.sin(axis);
  const u=p.poly.map(([x,y])=>x*c+y*s),v=p.poly.map(([x,y])=>y*c-x*s);
  const l=Math.min(...u),r=Math.max(...u),top=Math.min(...v),bottom=Math.max(...v);
  const w=r-l,h=bottom-top;
  const n=clamp(Math.ceil(w/21),2,11),radius=clamp(h*.19+8,12,18);
  const cs=Math.cos(a+axis),sn=Math.sin(a+axis);
  for(let j=0;j<n;j++){
   const xx=l+(j+.5+.13*Math.sin(5*j))*w/n;
   for(let k=0;k<(h>39?2:1);k++){
    const yy=(top+bottom)*.5+(h>39?(k-.5)*h*.45:0)+Math.sin(j*4+k)*4.5;
    const px=x+xx*cs-yy*sn,py=y+xx*sn+yy*cs;
    const dist=Math.hypot(px-e.x,py-e.y);
    const rise=ease((t-Math.min(.056,dist*.00043))/.134);
    fog.push([(px-e.x)*rise,(py-e.y)*rise,radius*(.98+.21*Math.cos(j*5+k))*rise]);
   }
  }
 }
 ctx.restore();
 ctx.save();ctx.translate(e.x+dx*.6,e.y-14*ashen);
 ctx.globalAlpha=1-ashen;
 fog.push([0,-4,8+swell*6],[-13*swell,-8*swell,6+swell*4],[14*swell,-5*swell,5+swell*4]);

 // Distant wisps first, followed by the smaller lobes at the point of contact.
 // Reuse the same shaded texture on every frame, including clients.
 const cloud=smokeLobe();
 for(let j=0;j<fog.length;j++){
  const [u,v,rr]=fog[j],rad=rr*(1-.47*ashen);
  if(rad<.55)continue;
  const x=u*(1-.31*shrink)+Math.sin(j*4)*(4*swell+14*ashen);
  const y=v*(1-.32*shrink)-(2*swell+5*ashen)*(j%4);
  ctx.globalAlpha=(1-ashen)*(.72+.12*Math.cos(j*2.4));
  ctx.drawImage(cloud,x-rad*1.06,y-rad*.96,rad*2.12,rad*1.92);
 }
 ctx.globalAlpha=1-ashen;
 for(const side of [-1,1]){
  const d=side*(5+23*swell+7*ashen);
  ellipse(ctx,d,-4-11*swell,2.2,2.2,'#ffdf79');
  ellipse(ctx,d*.5,-6-24*swell,1.65,1.65,'#fffdf1');
 }
 ctx.restore();
}
let smokeSprite;
function smokeLobe(){
 if(smokeSprite)return smokeSprite;
 const img=document.createElement('canvas');img.width=img.height=96;
 const c=img.getContext('2d'),g=c.createRadialGradient(37,30,4,48,48,48);
 g.addColorStop(0,'#fff9e9');g.addColorStop(.44,'#f8eed9');
 g.addColorStop(.74,'#e9dac2d0');g.addColorStop(.9,'#c6b8a060');
 g.addColorStop(1,'#b39b8200');
 c.fillStyle=g;c.fillRect(0,0,96,96);
 smokeSprite=img;return img;
}
function clearDepartures(out){
 const piecesOut=new Set(out.map(b=>b.structureId||b));
 const dead=bodies.slice(1).filter(b=>piecesOut.has(b.structureId||b));
 const lost=!free&&out.some(b=>!b.bonus);
 // One quiet burst per visible object, including multi-part tools.
 const shown=new Set();
 for(const b of out){
  const key=b.structureId||b;
  if(offSide(b)||shown.has(key))continue;
  const edge=b.verts.filter(v=>v.y>=b.maxY-1);
  const x=edge.reduce((sum,v)=>sum+v.x,0)/edge.length;
  if(x<0||x>W)continue;
  shown.add(key);
  groundPuff(x,b.structureId?dead.filter(o=>o.structureId===key):[b]);
 }
 if(shown.size)sound('poof');
 if(lost&&!lossPending)lose();
 breakBonds(dead);bodies=bodies.filter(b=>!dead.includes(b));
 if(dead.includes(hoverBody))hoverBody=null;
 if(dead.includes(dropBody)){
  if(free&&!dropIsBonus){nowPiece=nextPiece;nextPiece=randPiece()}
  dropBody=null;dropIsBonus=false;phase='resolve';impact=false;angle=pickupPose();aim=210;
 }else if(phase==='aim')phase='resolve';
 if(lossPending){quietSample=null;overTime=0;return}
 if(dead.includes(pawTarget)||bodies.length===1||(powerMode==='ice'&&liveObjectCount()<2))cancelPower();
 if(free)score=bodies.filter(b=>b.counted).length;
 stableTime=0;clearCountdown();updateUI();
}
function tick(dt){
 if(terminal())return;
 birdStep(dt);
 if(dropBody?.type===rewardPieces.gel&&!contactSoundPlayed)dropBody.vy=Math.min(dropBody.vy,235);
 const fallV=dropBody?rootOf(dropBody).vy:0;
 const contacts=step([...bodies,...logRelief,...ramps,...stones],params,dt),movable=bodies.slice(1);
 if(stones.some(b=>b.minY>H+5))stones=stones.filter(b=>b.minY<=H+5);
 const dropContacts=phase==='fall'&&dropBody?contacts.filter(c=>rootOf(c.a)===rootOf(dropBody)||rootOf(c.b)===rootOf(dropBody)):[];
 const stuck=compressGels(contacts,dt);
 const support=connected(contacts);lastSupport=support;
 const out=movable.filter(beyond);
 if(out.length){clearDepartures(out);return;}
 if(lossPending){settleLoss(dt,support);return;}
 warnFall(movable,support);
 const settled=movable.every(b=>Math.hypot(b.vx,b.vy)<12&&Math.abs(b.w)<.24),allSupported=movable.every(b=>support.has(b));
 const touched=dropContacts.length>0;
 if(touched){impact=true;if(!contactSoundPlayed){
  contactSoundPlayed=true;
  const flat=!!dropBody.type.voice&&fallV>35&&Math.cos(dropBody.angle)>.994&&dropContacts.some(c=>{
   const i=rootOf(c.a)===rootOf(dropBody)?1:-1;return c.n.y*i>.985&&c.points.length===2;
  });
  if(dropBody.type.kind!=='gel'&&(dropBody.type.voice||!stuck))sound(dropBody.type.voice?'cat':'impact',dropBody.type.voice,idOf(dropBody),flat);
 }}
 const autoFused=free?false:fuseAdjacentIce(dt,contacts,support);
 if((autoFused||stuck)&&phase==='aim'&&settled&&allSupported)saveCheckpoint();
 contactAge=(touched||movable.some(b=>support.has(b)&&(Math.abs(b.w)>.24||Math.abs(b.vx)>12)))?0:contactAge+dt;
 rocking=!settled&&(impact||phase==='resolve'||phase==='aim')&&(contactAge<.23||movable.some(b=>support.has(b)&&(Math.abs(b.w)>.24||Math.abs(b.vx)>12)));
 if(phase==='fall'||phase==='resolve'){
  pendingTime+=dt;
  const ready=settled&&allSupported&&(phase==='resolve'||!!dropBody&&support.has(dropBody));
  stableTime=ready?stableTime+dt:0;
  if(stableTime>=params.stableHold&&!powerMode){
   if(phase==='fall'||turnConsumed)next();
   else{phase='aim';impact=false;rocking=false;message('穩住了！ 繼續這一回合');updateUI();saveCheckpoint();}
  }else if(!powerMode){
   if(ready)message('確認平衡 '+Math.min(params.stableHold,stableTime).toFixed(1)+' / '+params.stableHold.toFixed(1)+' 秒');
   else if(rocking)message('搖搖欲墜…','danger');
   else if(phase==='fall'&&!impact)message('小心平衡…');
   else message('等待整座塔穩定…','danger');
  }
 }else if(rocking&&!powerMode)message('小心！上一回合尚未完全穩定','danger');
 if(gesture?.canLook&&(!settled||!allSupported||phase!=='aim'||rocking))gesture.canLook=false;
 if(!free)evaluateGoal(dt,settled,support);
 followTower(settled,allSupported,support);
}
let extra=0;
function fitStage(){
 const r=canvas.getBoundingClientRect();
 if(!r.width||!r.height)return;
 extra=Math.max(0,Math.round(W*r.height/r.width)-H);
 const size=2*(H+extra);
 if(canvas.height!==size)canvas.height=size;
}
if(typeof ResizeObserver!=='undefined')new ResizeObserver(fitStage).observe(canvas);
// Heights use the existing camera only. The scenery never samples individual pieces.
// A separate cached canvas avoids painting the panorama on every physics tick.
// Game units are independent of the canvas device pixel ratio.
const destinations=['京都・古都紅葉','白川鄉・雪國','上高地・穗高山谷','橫濱・港灣夜景'];
const tripArt={};
for(const [key,scenes,order,future] of [
 ['kyoto',[1],1],['hills54',[1,2],2],['snow',[2],3],['balloon',[2],4],
 ['kamikochi',[3],5],['kami-far',[3],6],['kami-mid',[3],7],['kami-front',[3],8],
 ['yokohama',[4],90,true],['park54',[4],91,true]
]){
 const img=tripArt[key]=new Image();preloader.add(img,'./assets/'+key+'.webp',scenes,order,null,!!future);
}
let seenStage=-1,dark=0,dusk=0,air=null,airWait=0,boomId=-1;
const sceneId=()=>free?0:stageIndex+1;
// The seagull and harbor scenery are reserved for future stage four.
const birdStyle=()=>sceneId()===3?0:sceneId()===4?3:sceneId();
function ease(v){v=clamp(v,0,1);return v*v*(3-2*v)}
let tripSky;
function season(){
 const k=sceneId(),h=H+extra,d=Math.max(0,-camera);
 if(k!==seenStage){
  if(!k){
   if(tripSky)tripSky.strip.width=1;
   if(destinationTile)destinationTile.pic.width=1;
   tripSky=destinationTile=null;
  }
  seenStage=k;air=null;airWait=0;happy=null;
  const el=$('arrival');el.getAnimations().forEach(a=>a.cancel());
  if(playing&&!free&&!terminal()){
   el.textContent=destinations[stageIndex];
   el.animate([{opacity:0},{opacity:1,offset:.12},{opacity:1,offset:.68},{opacity:0}],{duration:2050});
  }
 }
 // 90 s day, 30 s dissolve, 15 s dusk, 30 s dissolve, 90 s night, mirrored dawn.
 const u=skyTime%330,clock=Math.min(u,420-u);
 dark=k===4?1:k?0:ease((clock-135)/30);
 dusk=k?0:ease((clock-90)/30)*(1-dark);
 if($('play').classList.contains('night')!==(dark>.48))$('play').classList.toggle('night',dark>.48);
 if(!k)return;
 const colors=[null,['#95d3e1','#ffebc7','#ffedc3'],['#94bce0','#d3eaf9','#fcfdff'],['#96dbe8','#b2e5e8','#d3ece1'],['#202858','#5d6fa5','#c1a5c8']][k];
 ctx.save();ctx.translate(0,-extra);
 if(!tripSky||tripSky.k!==k||tripSky.h!==h){
  const strip=document.createElement('canvas');strip.width=W*2;strip.height=h*3;
  const pen=strip.getContext('2d',{alpha:false});
  if(!pen||pen.isContextLost?.()){ctx.fillStyle=colors[1];ctx.fillRect(0,0,W,h);ctx.restore();return}
  const g=pen.createLinearGradient(0,h,0,h*3);
  colors.forEach((v,i)=>g.addColorStop([0,.51,.89][i],v));
  pen.fillStyle=g;pen.fillRect(0,0,W*2,h*3);tripSky={k,h,strip};
  strip.addEventListener('contextlost',()=>{tripSky=null});
 }
 ctx.drawImage(tripSky.strip,0,Math.max(0,h-Math.round(d*.66)),W*2,h*2,0,0,W,h);
 if(k===4)stars(d,h);
 ctx.restore();
}
function stars(d,h){
 ctx.save();
 for(let j=1;j<87;j++){
  let y=((j*129.39+d*.28)%(h+18))-9;
  ctx.globalAlpha=dark*(.5+.26*Math.sin(skyTime*(.55+j%3*.22)+j*91))*ease((h*.67+d*.5-y)/60);
  const r=j%7?.72:1.24;
  ellipse(ctx,(j*197.39)%420,y,r,r,'#fffaeb');
 }
 ctx.restore();
}
// Register each landscape in the same three depth planes as the Fuji panorama.
const parallax=[.70,.85,1];
const panOffset=(d,i)=>Math.round(Math.round(d*2)*parallax[i])/2;
let destinationTile;
// Keep the summit and the houses in the same projection as 5.6. The firs
// and snowman are cut from the original art once, then ride the snow bank.
function snowPlanes(src){
 const layer=()=>{const c=document.createElement('canvas');c.width=c.height=840;return c.getContext('2d')};
 const mid=layer(),front=layer(),firs=layer(),man=layer();
 if(!mid||!front||!firs||!man)return null;
 mid.drawImage(src,0,0);
 // Fill beneath the previous snowman with the neighbouring empty drift.
 mid.save();mid.beginPath();mid.ellipse(48,534,68,44,0,0,Math.PI*2);mid.clip();
 mid.drawImage(src,125,489,125,90,0,489,125,90);mid.restore();
 const right=layer();if(!right)return null;
 right.drawImage(src,-120,-102,1008,1025);
 right.globalCompositeOperation='destination-in';
 const mask=right.createLinearGradient(347,0,378,0);
 mask.addColorStop(0,'#0000');mask.addColorStop(1,'#000');right.fillStyle=mask;right.fillRect(0,0,840,840);
 const fade=right.createLinearGradient(0,465,0,490);fade.addColorStop(0,'#000');fade.addColorStop(1,'#0000');
 right.fillStyle=fade;right.fillRect(0,0,840,840);
 mid.drawImage(right.canvas,0,0);
 // Mask both near silhouettes. The ridge layer stays visible when the camera rises.
 mid.save();mid.globalCompositeOperation='destination-out';
 mid.beginPath();mid.moveTo(0,205);mid.lineTo(55,217);mid.lineTo(83,264);mid.lineTo(104,265);
 mid.lineTo(137,409);mid.lineTo(139,443);mid.lineTo(99,466);mid.lineTo(0,462);mid.closePath();mid.fill();mid.restore();
 const profile=[[0,268],[13,267],[20,285],[28,274],[23,268],[30,254],[37,252],[29,248],[34,238],[36,232],[41,224],[47,235],[53,246],[49,252],[60,266],[54,271],[66,286],[62,294],[72,306],[80,305],[85,302],[76,300],[83,287],[87,284],[84,281],[90,270],[99,282],[96,286],[104,301],[98,305],[111,319],[106,324],[117,344],[111,353],[127,373],[123,385],[132,403],[126,413],[135,437],[119,442],[97,441],[94,458],[133,456],[160,483],[154,495],[0,495]];
 firs.drawImage(src,0,0);firs.globalCompositeOperation='destination-in';
 firs.beginPath();for(const [x,y] of profile)firs.lineTo(x,y);firs.closePath();firs.fill();
 const feather=(c,x,y,r,ry)=>{
  c.save();c.translate(x,y);c.scale(r,ry);
  const g=c.createRadialGradient(0,0,.66,0,0,1);g.addColorStop(0,'#000');g.addColorStop(1,'#0000');
  c.globalCompositeOperation='destination-in';c.fillStyle=g;c.fillRect(-20,-20,40,40);c.restore();
 };
 man.drawImage(src,0,0);feather(man,54,532,55,51);
 front.drawImage(mid.canvas,0,0);
 const bank=front.createLinearGradient(0,484,0,528);bank.addColorStop(0,'#0000');bank.addColorStop(1,'#000');
 front.globalCompositeOperation='destination-in';front.fillStyle=bank;front.fillRect(0,0,840,840);
 front.globalCompositeOperation='source-over';
 front.drawImage(firs.canvas,0,220,162,275,-19,170,250,424);
 front.drawImage(man.canvas,0,480,115,106,80,526,172.5,159);
 for(const c of [right,firs,man])c.canvas.width=1;
 return {middle:mid.canvas,near:front.canvas};
}
function destination(k){
 const src=tripArt[['','kyoto','snow','kamikochi','yokohama'][k]];
 if(k===3)return src;
 if(!src.naturalWidth)return src;
 if(destinationTile?.src===src)return destinationTile.pic;
 let snowLayers;
 const pic=document.createElement('canvas');pic.width=840;pic.height=k===1?974:840;
 const pen=pic.getContext('2d');if(!pen||pen.isContextLost?.())return src;
 if(k===1){
  // Five rooflines. Register the extra middle storey at the balcony seam.
  pen.drawImage(src,0,0,840,250,0,0,840,250);
  pen.drawImage(src,0,190,310,60,-3,250,316,60);
  pen.drawImage(src,0,250,840,388,0,310,840,388);
  pen.drawImage(src,0,638,840,202,0,698,840,276);
 }else if(k===2){
  snowLayers=snowPlanes(src);
  if(snowLayers){
   pen.drawImage(snowLayers.middle,0,0);pen.drawImage(snowLayers.near,0,0);
  }else pen.drawImage(src,0,0);
 }else pen.drawImage(src,0,0,pic.width,pic.height);
 if(k===4){
  // The moving wheel lives behind the warehouses. Cut along the roofs and keep the piers.
  pen.save();pen.scale(2,2);pen.beginPath();pen.moveTo(0,0);pen.lineTo(165,0);
  for(const [x,y] of [[165,132],[154,134],[150,148],[136,155],[127,164],[124,170],[112,170],[112,166],[74,166],[74,170],[45,170],[45,163],[33,159],[33,149],[26,149],[26,142],[6,142],[6,143],[0,143]])pen.lineTo(x,y);
  pen.closePath();pen.clip();pen.clearRect(0,0,168,180);pen.restore();
  // Low, hazy roofs conceal the seam behind the warehouse ridgeline.
  pen.save();pen.scale(2,2);
  for(const [x,y,w] of [[31,157,9],[39,161,16],[55,158,14],[67,163,9],[106,157,11],[117,161,10],[128,153,15],[143,147,13]]){
   rect(pen,x,y,w,171-y,1.1,'#a6a8cf');
   for(let u=x+2;u<x+w-1;u+=4)for(let v=y+2;v<170;v+=3){pen.fillStyle='#ffe4acbb';pen.fillRect(u,v,2,1)}
  }
  pen.restore();
  // Grade only the distant layer once, before the three depth planes move.
  // Keep warm windows independent of the cool, unlit facades.
  const frame=pen.getImageData(0,0,840,548),px=frame.data;
  for(let i=0;i<px.length;i+=4){
   if(!px[i+3])continue;
   const x=i/4%840,y=Math.floor(i/3360),r=px[i],g=px[i+1],b=px[i+2];
   const water=y>=414,hotel=x>=429&&x<528&&y>219&&y<351;
   const lit=water?clamp((g-150)/47,0,1):clamp((g-159)/34,0,1)*clamp((r-b+52)/64,0,1);
   const value=water?.21:hotel?.36:x<424?.22:.31;
   const k=value*(1-(water?.49:hotel?.36:y>340?.49:.78)*lit);
   px[i]=r*(1-k)+lit*(water?16:31);
   px[i+1]=g*(1-.91*k)+lit*(water?10:20);
   px[i+2]=b*(1-.65*k)+lit*4;
  }
  pen.putImageData(frame,0,0);
  // Long roof lights, thin luminous edges and short, broken reflections.
  pen.save();
  const tube=(path,color,core,w=2)=>{
   pen.save();pen.shadowColor=color;pen.shadowBlur=8;
   line(pen,path,color,w+1.8);pen.shadowBlur=0;
   line(pen,path,core,w);pen.restore();
  };
  for(const path of [[[538,279],[549,274],[555,270],[563,269],[573,269]],
   [[576,253],[585,251],[597,245],[604,244],[623,245]],
   [[626,217],[642,214],[650,210],[663,199],[672,195],[687,194],[703,201]]])
   tube(path,'#43daff','#c6fcff');
  tube([[432,348],[437,316],[448,288],[462,266],[481,247],[501,234],[520,227]],'#ff375d','#ffb6a5',2.8);
  for(const x of [741,795])tube([[x,40],[x,123]],'#ff2854','#ffb89f',3.6);
  for(const x of [732,803])tube([[x,151],[x+(x<750?-8:8),334]],'#69d7ff','#cafaff',1.7);
  for(const y of [62,143,248,334])tube([[755,y],[781,y]],y===143?'#ff3454':'#ff885f',y===143?'#ffaca3':'#fff6be',2.35);
  for(const [x,w,col] of [[44,157,'#ffba71'],[246,151,'#ffa772'],[526,64,'#7ee9ff'],[644,68,'#eb9fdf'],[737,63,'#74eaff']]){
   pen.globalAlpha=.85;line(pen,[[x,403],[x+w,403]],col,2.2);
  }
  for(const [x,col] of [[98,'#ffc782'],[172,'#ff95bb'],[319,'#ffc573'],[477,'#ff6385'],[557,'#62efff'],[624,'#8aeeff'],[696,'#ff91cd'],[770,'#ff6879']]){
   for(let j=0;j<23;j++){
    const u=x+Math.sin(j*177+x)*9,v=417+j*5.2,w=4+5*Math.sin(j*41+x)**2;
    pen.globalAlpha=(.55-.018*j)*(.66+.34*Math.cos(j*15));line(pen,[[u-w,v],[u+w,v]],col,1.7);
   }
  }
  pen.restore();
  // Blue ambient light along the near lawn, retaining the watercolor grass texture.
  const light=pen.createLinearGradient(0,545,0,840);
  light.addColorStop(0,'#356a8630');light.addColorStop(1,'#385a8340');
  pen.fillStyle=light;pen.fillRect(0,548,840,292);
  pen.fillStyle='#777d977a';pen.fillRect(0,544,840,4);
  pen.fillStyle='#eaeaca94';pen.fillRect(0,544,840,1.4);
 }
 pic.addEventListener('contextlost',()=>{if(destinationTile?.pic===pic)destinationTile=null});
 destinationTile={src,pic,snowLayers};return pic;
}
// Each stop follows a smooth coast. The angle stays continuous across cycles.
function wheelPhase(time){
 const n=Math.floor(time/26),t=time-n*26;
 const travel=t<2?t*t/4:t<16?t-1:t<18?16-(18-t)**2/4:16;
 const glow=t<18?0:ease((t-18)/2.5)*(1-ease((t-22)/3.4));
 return {angle:(16*n+travel)*Math.PI/56,glow,n};
}
function harborWheel(ctx=canvas.getContext('2d')){
 ctx.save();ctx.translate(89.5,95);ctx.globalAlpha=.82;
 const {angle,glow,n}=wheelPhase(skyTime),step=2*Math.PI/28;
 const rim=(r,col,w)=>{ctx.strokeStyle=col;ctx.lineWidth=w;ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);ctx.stroke()};
 for(let i=0;i<28;i++){
  const t=angle+step*i,x=Math.cos(t),y=Math.sin(t);
  line(ctx,[[0,0],[x*68,y*68]],i%2?'#86c9e8':'#8bd4c4',1.05);
 }
 if(glow>0){
  ctx.save();
  const rgb=n%2?['#66eed1','#7ec5ff','#a6f4e5']:['#70c0ff','#64e4c5','#96ddff'];
  for(let i=0;i<28;i++){
   const a=angle+step*i,x=Math.cos(a),y=Math.sin(a);
   const color=i%4===0?'#b8fff0':rgb[Math.floor(i/2)%3],ray=[[x*8,y*8],[x*61,y*61]];
   ctx.globalAlpha=glow*.11;line(ctx,ray,color,5);
   ctx.globalAlpha=glow*.27;line(ctx,ray,color,2.65);
   ctx.globalAlpha=glow*.98;line(ctx,ray,color,1.95);
  }
  ctx.restore();
 }
 rim(29,'#98d4dd',1.25);rim(45,'#8ccedc',1.15);ctx.save();
 ctx.globalAlpha=.59+.065*Math.sin(skyTime*1.7);
 rim(63,'#f57c86',3.4);rim(62.5,'#ffd4b5',1.45);
 ctx.restore();
 for(let i=0;i<28;i++){
  const t=angle+step*i,x=Math.cos(t)*70,y=Math.sin(t)*70;
  ellipse(ctx,x,y,4.85,4.85,i%3?'#ec9676':'#eb8498');
  ctx.save();ctx.globalAlpha=.39+.23*Math.sin(skyTime*.55+i*.45);
  ellipse(ctx,x,y,4.65,4.65,i%4?'#ffca92':'#ffaec7');ctx.restore();
  rect(ctx,x-3.85,y-1.85,7.7,3.9,1.7,i%3?'#fff2ac':'#ffe0b1');
  line(ctx,[[x,y-1.8],[x,y+1.9]],'#ffb086',.9);
  ellipse(ctx,x-.35,y-3,2.9,.7,'#ffd9c5');
 }
 for(const side of [-1,1]){
  line(ctx,[[side*34,84],[0,0]],'#da938b',7);
  line(ctx,[[side*34-1,84],[-1,0]],'#ffcfb7',4.5);
 }
 ellipse(ctx,0,0,7.3,7.3,'#e9a196');ellipse(ctx,-.5,-1,6.45,6.15,'#ffddbb');ctx.restore();
}
// The raised camera reveals new painted ridges under the tree silhouettes.
// Cache the mattes; frame work remains three texture draws, like Fuji.
function splitView(img,k,snowLayers){
 const src=tripArt.hills54;if(!src.naturalWidth)return null;
 const ky=k===1,layers=[];
 const outline=ky?[[0,0],[138,0],[138,212],[160,224],[183,247],[217,261],[242,254],[276,231],[306,220],[324,204],[346,196],[352,0],[420,0]]:
 [[0,196],[38,187],[61,182],[74,178],[92,176],[106,169],[135,170],[154,172],[180,170],[204,162],[232,149],[258,151],[282,135],[315,121],[331,132],[359,145],[378,134],[403,140],[420,137]].map(([x,y])=>[x<72?-6+x*1.202:x<197?x:1.2*x-60,x>72&&x<197?y:232+(y-232)*566/464]);
 for(let i=0;i<3;i++){
  const ground=ky?355:84,top=i===0?(ky?144:42):i===1?(ky?0:65):ground;
  const bottom=i===0?(ky?350:295):i===1?(ky?ground+58:420):img.height/2;
  const tile=document.createElement('canvas');tile.width=840;tile.height=2*(bottom-top);
  const c=tile.getContext('2d');if(!c||c.isContextLost?.())return null;
  tile.addEventListener('contextlost',()=>{destinationTile=null});
  const fade=(y,len)=>{
   c.globalCompositeOperation='destination-in';
   const g=c.createLinearGradient(0,y,0,y+len);g.addColorStop(0,'#0000');g.addColorStop(1,'#000');
   c.fillStyle=g;c.fillRect(0,0,tile.width,tile.height);c.globalCompositeOperation='source-over';
  };
  if(i===0){
   if(ky)c.drawImage(src,0,0,1050,287,0,0,840,tile.height);
   else c.drawImage(src,0,357,1050,343,0,0,840,tile.height);
   fade(0,ky?110:55);
  }else{
   c.drawImage(snowLayers?(i===1?snowLayers.middle:snowLayers.near):img,0,-top*2);
   if(i===1){
    const mask=document.createElement('canvas');mask.width=840;mask.height=tile.height;
    const m=mask.getContext('2d');if(!m)return null;
    m.scale(2,2);m.translate(0,-top);m.beginPath();m.moveTo(0,bottom);
    for(const [x,y] of outline)m.lineTo(x,y);
    m.lineTo(420,bottom);m.closePath();m.fill();
    c.globalCompositeOperation='destination-in';c.filter=ky?'blur(7px)':'blur(6px)';c.drawImage(mask,0,0);c.filter='none';c.globalCompositeOperation='source-over';
   }else if(!snowLayers)fade(0,35);
  }
  layers.push({tile,top});
 }
 return layers;
}
// Draw once in the park layer, anchored to the existing path and camera.
function harborLantern(c){
 c.save();c.translate(735,571);c.scale(1.003,1.003);
 const shade=(r,colors)=>{
  const g=c.createLinearGradient(-r,0,r,0);
  colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));return g;
 };
 const iron=r=>shade(r,['#3c4758','#748596','#5c6b7a','#404c5e','#323c4e']);
 const brass=r=>shade(r,['#846247','#f2cc8c','#cb9f61','#a07951','#775a49']);
 const trim=(y,r,h,material=iron)=>{
  rect(c,-r,y,2*r,h,Math.min(h/2,2),material(r));
  line(c,[[-r+1,y+.3],[r-1,y+.3]],'#fae7bc60',.95);
  line(c,[[-r+1,y+h],[r-1,y+h]],'#2b354ab5',1.1);
 };
 const cast=(d,g,stroke='#354458',w=1.25)=>{
  const p=new Path2D(d);c.fillStyle=g;c.fill(p);
  if(stroke){c.lineJoin='round';c.strokeStyle=stroke;c.lineWidth=w;c.stroke(p)}
 };
 ellipse(c,0,-1,23,4,'#5c485639');ellipse(c,0,-2,17,3,'#45384948');
 // Plinth, tapered shaft and ferrules, all on the same vertical axis.
 cast('M-6 -217 L6 -217 L8 -96 L-8 -96Z',iron(7));
 line(c,[[-3,-214],[-4.2,-102]],'#aec0cb88',1.15);
 cast('M-8 -99 L8 -99 Q8 -92 10 -87 L12 -37 Q12 -32 15 -29 L15 -16 L19 -9 L19 -4 Q0 0 -19 -4 L-19 -9 L-15 -16 L-15 -29 Q-12 -32 -12 -37 L-10 -87 Q-8 -92 -8 -99Z',iron(16));
 for(const i of [-1,0,1])line(c,[[i*5,-83],[i*6.6,-41]],'#2b38486e',1.45);
 trim(-101,10,6);trim(-94,9.5,2.3,brass);trim(-36,14,6);trim(-18,16,4);trim(-10,20,6);
 cast('M-14 -232 L14 -232 Q14 -226 7 -223 L7 -215 L-7 -215 L-7 -223 Q-14 -226 -14 -232Z',iron(14));
 trim(-219,9,4,brass);trim(-214,8.7,4);
 // Three warm glass panels, with the brightest face towards the viewer.
 const pane=c.createLinearGradient(0,-267,0,-233);
 pane.addColorStop(0,'#eab06b');pane.addColorStop(.25,'#fae39c');pane.addColorStop(.56,'#faf5d0');pane.addColorStop(1,'#edbd74');
 cast('M-22 -267 H22 L15 -233 H-15Z',pane,'#54493c',2.6);
 cast('M-20 -265 L-11 -265 L-7 -234 L-14 -234Z','#e49c536b',null);
 cast('M20 -265 L11 -265 L7 -234 L14 -234Z','#d18b4d55',null);
 for(const sign of [-1,1])line(c,[[sign*10,-266],[sign*7,-233]],'#8a6244',1.9);
 ellipse(c,-2,-250,4.4,9,'#faf7e7bb');
 trim(-235,17,4.7);trim(-230.5,13,2,brass);
 // Hipped roof, small finial and a quiet brass lip.
 cast('M-25 -270 Q-10 -277 -5 -286 H5 Q10 -277 25 -270Z',iron(23));
 cast('M-24 -270 Q-10 -277 -5 -286 L-2 -286 L-10 -270Z','#cdac8259',null);
 line(c,[[-3,-285],[-10,-271]],'#ebcfa577',1.2);
 line(c,[[3,-285],[10,-271]],'#2a394d88',1.2);
 trim(-271,26,4);trim(-267,23,2.1,brass);
 trim(-289,6,4);ellipse(c,0,-294,5.1,5.1,brass(5));
 ellipse(c,-1.8,-296,1.45,1.1,'#fae1abb5');
 c.restore();
}
let parkTile;
function park(){
 const src=tripArt.park54;
 if(!src.naturalWidth||parkTile)return parkTile;
 const el=document.createElement('canvas');el.width=840;el.height=848;
 const c=el.getContext('2d');if(!c||c.isContextLost?.())return null;
 el.addEventListener('contextlost',()=>parkTile=null);
 // Fit the lamp, path and lawn to the same horizon on every device.
 // Continue the original tiles towards the viewer. Keep the rear fence
 // and skyline at their original heights. Coordinates below use 840x560.
 const tile=(x,y,w,h,u,v,a,d)=>c.drawImage(src,1.25*x,1.25*y,1.25*w,1.25*h,u,v,a,d);
 tile(0,0,840,330,0,104,840,420);
 tile(0,330,840,22,0,524,840,61);
 tile(0,352,840,208,0,585,840,263);
 c.clearRect(0,355,125,230);
 tile(203,330,125,22,0,524,125,61);
 tile(203,228,125,102,0,394,125,130);
 c.save();c.beginPath();c.moveTo(0,355);c.lineTo(50,355);c.lineTo(81,454);
 c.lineTo(98,466);c.lineTo(92,471);c.lineTo(111,497);c.lineTo(103,499);c.lineTo(113,526);c.lineTo(111,539);c.lineTo(119,540);c.lineTo(120,549);c.lineTo(114,553);c.lineTo(129,560);c.lineTo(120,561);c.lineTo(130,574);c.lineTo(119,585);c.lineTo(0,585);c.closePath();c.clip();
 tile(0,189,134,163,0,376,134,209);c.restore();
 c.clearRect(608,0,232,443);
 // Continue a section of open rail behind the new position of the post.
 c.clearRect(725,425,115,151);
 tile(542,252,115,78,725,425,115,99);
 tile(542,330,115,22,725,524,115,61);
 c.save();c.translate(840,586);c.scale(-.63,.62);
 tile(0,229,125,122,0,-122,125,122);c.restore();
 harborLantern(c);
 // Bring the near left flowers up and in, retaining a natural crop on the edge.
 // Set the left flowers further back. Blend the edges across turf only.
 const patch=document.createElement('canvas');patch.width=203;patch.height=218;
 const paint=patch.getContext('2d');
 paint.drawImage(src,272,479,254,216,0,0,203,218);
 paint.drawImage(src,0,548,231,142,0,0,185,144);
 paint.globalCompositeOperation='destination-in';
 for(const [x,y] of [[201,0],[0,218]]){
  const fade=paint.createLinearGradient(0,0,x,y);
  fade.addColorStop(0,x?'#fff':'#fff0');fade.addColorStop(.1,'#fff');
  fade.addColorStop(.77,'#fff');fade.addColorStop(1,'#fff0');
  paint.fillStyle=fade;paint.fillRect(0,0,203,218);
 }
 const bottom=paint.createLinearGradient(0,114,0,148);
 bottom.addColorStop(0,'#fff0');bottom.addColorStop(1,'#fff');
 const soften=document.createElement('canvas');soften.width=203;soften.height=218;
 const buffer=soften.getContext('2d');
 buffer.drawImage(src,272,479,254,216,0,0,203,218);
 buffer.globalCompositeOperation='destination-in';buffer.fillStyle=bottom;buffer.fillRect(0,0,203,218);
 paint.globalCompositeOperation='source-atop';paint.drawImage(soften,0,0);
 c.drawImage(patch,0,631);
 // Only the left crown needs a soft return at its cropped edge.
 c.save();c.translate(0,104);c.scale(1,-1);
 c.drawImage(src,0,0,260,166,0,0,208,104);c.restore();
 c.globalCompositeOperation='destination-in';
 const fade=c.createLinearGradient(0,0,0,96);fade.addColorStop(0,'#0000');fade.addColorStop(.82,'#000');c.fillStyle=fade;c.fillRect(0,0,840,848);
 // Pull the left branches back toward the frame, preserving the wheel's silhouette.
 c.globalCompositeOperation='destination-out';
 const prune=c.createLinearGradient(28,0,110,0);prune.addColorStop(0,'#0000');prune.addColorStop(1,'#000');
 c.fillStyle=prune;c.fillRect(0,0,242,280);
 c.globalCompositeOperation='source-atop';
 const tint=c.createLinearGradient(0,0,0,848);
 tint.addColorStop(0,'#4b518680');tint.addColorStop(.49,'#5057902e');tint.addColorStop(.65,'#5567964a');tint.addColorStop(1,'#45738a60');
 c.fillStyle=tint;c.fillRect(0,0,840,848);
 c.globalCompositeOperation='source-over';
 parkTile=el;return el;
}
// Kamikochi: three registered planes, the same .70/.85/1 parallax as
// the other destinations. The foreground bank masks every river highlight.
// The soft bands are cached once, then move in one direction at different
// speeds. No water texture is read back or regenerated on the frame clock.
let riverGlints;
function kamikochiGlints(){
 if(riverGlints)return riverGlints;
 riverGlints=['#eaffff','#b9edf1','#348aa2'].map(color=>{
  const c=document.createElement('canvas');c.width=96;c.height=8;
  const p=c.getContext('2d'),g=p.createLinearGradient(0,0,96,0);
  g.addColorStop(0,color+'00');g.addColorStop(.18,color+'80');
  g.addColorStop(.52,color);g.addColorStop(.82,color+'8c');g.addColorStop(1,color+'00');
  p.fillStyle=g;p.beginPath();p.ellipse(48,4,48,3.5,0,0,2*Math.PI);p.fill();
  return c;
 });return riverGlints;
}
function kamikochiLandscape(){
 const h=H+extra,d=Math.max(0,-camera),size=672,start=h-size;
 const far=start+panOffset(d,0),mid=start+panOffset(d,1),front=start+panOffset(d,2);
 const f=tripArt['kami-far'],m=tripArt['kami-mid'],n=tripArt['kami-front'];
 ctx.save();ctx.translate(0,-extra);
 if(!(f.naturalWidth&&m.naturalWidth&&n.naturalWidth)){
  const img=tripArt.kamikochi;if(img.naturalWidth&&front<h)ctx.drawImage(img,0,front,W,size);
  ctx.restore();return;
 }
 // Coordinates in 420 x 672 artwork units. Keep the recognizable summits
 // and bridge rigid; the dense forest and open water absorb the separation.
 const strip=(img,a,b,y,stretch=0)=>{
  if(y<h&&y+(b-a)+stretch>0)ctx.drawImage(img,0,a*2,840,(b-a)*2,0,y,W,b-a+stretch);
 };
 strip(f,0,336,far);
 const seam=mid-far;
 for(let i=0;i<10;i++){
  const a=336+i*70/10,b=a+7,sa=ease(i/10)*seam,sb=ease((i+1)/10)*seam;
  strip(f,a,b,far+a+sa,sb-sa);
 }
 strip(m,406,482,mid+406);
 strip(m,482,544,mid+482,front-mid);
 // Slightly brighter, softer moving glints and a few muted teal streaks.
 // Nearer ripples move faster than distant ones; the soft tips wrap entirely
 // outside the viewport. The bank is painted AFTER the water, as before.
 const waterTop=mid+483,waterBottom=front+531;
 if(waterTop<h&&waterBottom>0){
  ctx.save();ctx.beginPath();ctx.rect(0,Math.max(0,waterTop),W,Math.max(0,Math.min(h,waterBottom)-Math.max(0,waterTop)));ctx.clip();
  const glints=kamikochiGlints();
  for(let i=0;i<38;i++){
   const q=(.5+(i*37%101))/101;
   const y=waterTop+q*(waterBottom-waterTop);
   const len=(14+(i*19%45))*(.63+.64*q),speed=15+19*q+(i%5)*1.5,span=W+2*len;
   const x=((i*89-skyTime*speed)%span+span)%span-len;
   const depth=.72+.28*q,pulse=.87+.13*Math.sin(skyTime*.83+i*2.1);
   const opacity=(i%5===0?.34:.48)*depth*pulse*ease((y-waterTop)/5)*ease((waterBottom-y)/6);
   const thickness=(.95+(i%3)*.36)*(.72+.65*q);
   ctx.globalAlpha=opacity;ctx.drawImage(glints[i%5===0?2:i%3===0?1:0],x,y-thickness/2,len,thickness);
  }
  ctx.restore();
 }
 if(front<h)ctx.drawImage(n,0,front,W,size);
 ctx.restore();
}
function landscape(){
 if(sceneId()===3){kamikochiLandscape();return;}
 const k=sceneId(),img=destination(k),h=H+extra,d=Math.max(0,-camera);
 ctx.save();ctx.translate(0,-extra);
 const size=img.height/2,start=h-size,far=start+panOffset(d,0),mid=start+panOffset(d,1),front=start+panOffset(d,2);
 if(img.width&&far<h&&k!==4){
  const split=destinationTile?.pic===img?(destinationTile.split??=splitView(img,k,destinationTile.snowLayers)):null;
  if(split)split.forEach(({tile,top},i)=>{
   const y=start+panOffset(d,i)+top;
   if(y<h)ctx.drawImage(tile,0,y,W,tile.height/2);
  });
  else ctx.drawImage(img,0,mid,W,size);
 }
 if(k===4){
  if(img.width&&far<h){
   ctx.save();ctx.translate(0,far-13);
   if(img!==tripArt.yokohama)harborWheel();
   ctx.drawImage(img,0,0,840,414,0,0,W,207);
   // A broad strip of reflected lights joins the city and the nearer path.
   const wave=mid-far,edge=front-far;
   ctx.drawImage(img,0,414,840,32,0,207,W,16+wave);
   ctx.drawImage(img,0,446,840,94,0,223+wave,W,62+edge-wave);
   ctx.drawImage(img,0,540,840,300,0,285+edge,W,155);
   for(let i=0;i<20;i++){
    const u=skyTime*(1+i%4*.2)+i*9;
    ctx.globalAlpha=.25+.14*Math.sin(u);
    ellipse(ctx,(i*71)%420+1.7*Math.sin(u),221+wave+i*31%43,2+i%5,.64,i%3?'#ffdc8e':'#9bf8ff');
   }
   ctx.restore();
  }
  const garden=park();
  if(garden&&front<h+4)ctx.drawImage(garden,0,front-4,W,424);
 }else for(let i=0;i<(k===2?43:15);i++){
  const t=skyTime*(.58+i%4*.14),y=((i*133+skyTime*(12+i%7*3)+(k===2?d*.71:0))%(h+28))-14;
  const x=12+(i*149)%398+Math.sin(t+i)*18;
  if(k===2){ellipse(ctx,x,y,1+i%3*.6,1+i%3*.6,'#ffffffbd');continue;}
  const opacity=leafOpacity(i,d,h,1);if(!opacity)continue;
  ctx.save();ctx.globalAlpha=opacity;ctx.translate(x,y);ctx.rotate(i+t);ctx.scale(.64+Math.sin(t)*.24,.72);
  ctx.beginPath();ctx.moveTo(0,6);for(const [a,b] of [[-7,3],[-4,1],[-6,-4],[-2,-2],[0,-9],[2,-2],[6,-4],[4,1],[7,3]])ctx.lineTo(a,b);
  ctx.fillStyle=['#bd492abb','#e58332cc','#f3ae42dd'][i%3];ctx.fill();ctx.restore();
 }
 ctx.restore();
}
function fujiLight(harbor=false){
 if(dark<.001)return;
 const h=H+extra,d=-camera;
 ctx.save();ctx.translate(0,-extra);
 const lake=harbor?h+100:h*.851+d*.85;
 if(lake<h){
  ctx.globalAlpha=dark*.92;
  for(const x of [52,56,226,232,319,326,391,397,401]){
   rect(ctx,x,lake-7,2.4,2.1,.5,'#ffda8e');
   for(let j=0;j<5;j++)ellipse(ctx,x+Math.sin(skyTime+j)*1.4,lake+4+j*3,1.6,.39,'#ffd88699');
  }
 }
 if(dark>.76){
  const n=finale?501:Math.floor(skyTime/14),t=finale?reviewTime-4.15:skyTime-14*n;
  if(harbor&&n%2===0){ctx.restore();return;}
  for(let i=0;i<(finale?5:2);i++){
   const a=t-i*(finale?.77:1.22);if(a>3.4||a<0)continue;
   const x=finale?[75,345,129,312,77][i]:(n+i)%2?90:313,y=h*(.27+.035*((n+i)%5)),r=finale?44+9*(i%3):i?37:54;
   const color=['#ffa7be','#ffde8a','#a3edff','#c6b8ff'][(i+n)%4];
   ctx.globalAlpha=dark*ease((dark-.76)/.2)*(harbor&&!finale?ease((d-435)/48):1);
   if(a<.68){line(ctx,[[x,y+155*(1-a/.68)+10],[x,y+155*(1-a/.68)]],color,1.45);continue;}
   const q=(a-.68)/2.72;
   if(ctx.globalAlpha>.25&&a>.97&&a<1.16&&boomId!==n*2+i){boomId=n*2+i;softBoom();}
   const alpha=ctx.globalAlpha*(1-ease(q));
   for(let j=0;j<50;j++){
    const f=j*2.3999,dr=(1-Math.exp(-q*4))*r*(j%3?1:.62);
    const dx=Math.cos(f)*dr,dy=Math.sin(f)*dr;
    ctx.globalAlpha=alpha*(.85+.15*Math.cos(j+q*20));
    line(ctx,[[x+dx*.8,y+dy*.8+q*q*23],[x+dx,y+dy+q*q*27]],j%4?color:'#fff5d1',1.9);
    if(lake<h&&j%3===0){ctx.globalAlpha=alpha*.49;ellipse(ctx,x+dx*.6+4*Math.sin(j+skyTime*5),lake+3+j*.62,4,.8,color);}
   }
  }
 }
 ctx.restore();
}
let distantBoom;
function softBoom(){
 if(!ac||!$('sound').checked||ac.state!=='running')return;
 if(!distantBoom){
  // A single soft pressure wave plus air rumble, prefiltered once at audio rate.
  const sr=ac.sampleRate,n=Math.ceil(1.55*sr),buf=ac.createBuffer(1,n,sr),a=buf.getChannelData(0);
  const w=1-Math.exp(-2*Math.PI*175/sr);
  let v=0,z=0;
  for(let j=0;j<n;j++){
   const t=j/sr;
   v+=w*(Math.random()*2-1-v);z+=w*(v-z);
   const pressure=Math.sin(2*Math.PI*(55*t+5.5*(1-Math.exp(-8*t))));
   a[j]=(.086*pressure*Math.exp(-6.8*t)+.89*z*Math.exp(-2.9*t))*ease(t/.065)*(1-ease((t-1.23)/.32));
  }
  distantBoom=buf;
 }
 const src=ac.createBufferSource();src.buffer=distantBoom;src.playbackRate.value=.94+Math.random()*.11;
 src.connect(ac.destination);src.start();
}
tripArt.jet520=preloader.add(new Image(),'./assets/jet520.webp',[4],92,null,true);
function aircraft(){
 const k=sceneId(),d=-camera;
 if(!k||k===3||terminal()||browsing())return;
 if(!air&&d>[0,158,259,340,340][k]&&skyTime>airWait)air={t:skyTime,dir:Math.random()<.5?1:-1};
 if(!air)return;
 const u=(skyTime-air.t)/[0,13,25,16,16][k];
 if(u>1){air=null;airWait=skyTime+42+Math.random()*40;return;}
 ctx.save();ctx.translate(210+(u-.5)*540*air.dir,124-extra+26*Math.sin(u*3.14)+Math.min(75,(d-200)*.18));
 ctx.scale(air.dir,1);ctx.globalAlpha=.84*ease((d-92)/70);
 if(k===2){ctx.rotate(.07*Math.sin(4*u));if(tripArt.balloon.naturalWidth)ctx.drawImage(tripArt.balloon,-15,-21,30,42);}
 if(k===1){
  ctx.rotate(-.09);ellipse(ctx,0,0,21,4.7,'#944d39');ellipse(ctx,-17,-4,4,6,'#ac6545');
  ellipse(ctx,10,-3,5,3.4,'#4f4a4a');rect(ctx,16,-4,5,8,2,'#e2bc74');
  for(const i of [-6,8])line(ctx,[[i,-10],[i+3,6]],'#65554b',1.2);
  for(const i of [-9,5])rect(ctx,-12,i,27,3.5,1.6,'#fff0bd','#b26545');
  ellipse(ctx,22,0,1.2,4+6*Math.abs(Math.sin(skyTime*36)),'#67503b9e');
  for(let x of [4,12])ellipse(ctx,x,9,2.4,2.4,'#5b4c47');
 }else if(k===4){
  // Side/slight underside profile: the wing's lower side, never its top.
  ctx.rotate(-.035);
  const jet=tripArt.jet520;
  if(jet.naturalWidth){
   const w=65,h=w*jet.naturalHeight/jet.naturalWidth;
   ctx.drawImage(jet,-w/2,-h/2,w,h);
  }else{
   fillShape(ctx,[[-23,-1],[-28,-12],[-23,-12],[-14,0]],'#8298b6','#8897ad',.45);
   rect(ctx,-28,-4,59,8,4,'#dce4e9','#9daac1');
   fillShape(ctx,[[8,1],[-15,8],[-20,8],[-8,2]],'#9dadc3','#8292af',.45);
   rect(ctx,-7,4,9,4,2,'#acb9cc','#7d8eaa');
   for(let dx=-15;dx<19;dx+=3.5)ellipse(ctx,dx,-1.1,.7,.65,'#7489aa');
  }
 }
 ctx.restore();
}

// Only the physics owner picks flights and applies forces. The wire state contains no body pointers.
let bird=null,birdWait=0,serial=0,visitorHit=null;
const flocks=[
 {scale:.78,mass:.102,rate:5.8,back:'#95ad49',shade:'#5d773f',belly:'#f0eaaa',bill:'#805739'},
 {scale:.78,mass:.135,rate:3.5,back:'#414663',shade:'#202433',belly:'#383c52',bill:'#252935'},
 {scale:.78,mass:.096,rate:6.4,back:'#f7f5ed',shade:'#594f4d',belly:'#fff8ef',bill:'#54403b'},
 {scale:.78,mass:.122,rate:2.65,back:'#f8f7ed',shade:'#758297',belly:'#fffcf7',bill:'#fbb858'}
];
function resetWildlife(){
 eagleHigh=false;eagleSeen=false;seenStage=-1;boomId=-1;happy=visitorHit=bird=null;birdWait=15+21*Math.random();petReady=0;idleAt=45+Math.random()*65;
}
function perch(eagle=false){
 // A nearly level exposed edge rather than the bounding-box center of an irregular toy.
 const candidates=[];let catTop=Infinity;
 for(const b of bodies.slice(1)){
  if(!lastSupport.has(b)||!(b.counted||b.bonus||eagle&&b.type.assemblyArt&&rootOf(b).parts?.some(o=>o.counted))||b.minY-camera>H-12||b.minY-camera<136-extra)continue;
  if(eagle&&b.type.kind==='cat'){catTop=Math.min(catTop,b.minY);continue;}
  for(let i=0;i<b.verts.length;i++){
   const p=b.verts[i],q=b.verts[(i+1)%b.verts.length],dx=q.x-p.x;
   if(Math.abs(dx)<10||Math.abs((q.y-p.y)/dx)>.26)continue;
   const frac=eagle ? .5 : Math.abs(dx)>48?.5+(Math.random()-.5)*.48:.5;
   const x=p.x+frac*dx,y=p.y+frac*(q.y-p.y);
   if(y>b.minY+7||x<36||x>W-36||y>b.y)continue;
   if(bodies.some(o=>o!==b&&!o.static&&o.maxX>x-15&&o.minX<x+15&&o.minY<y-1&&o.maxY>y-48))continue;
   candidates.push({id:idOf(b),x,y,...(eagle?{surface:Math.atan((q.y-p.y)/dx),room:Math.abs(dx)-.5*Math.abs(x-b.x)}:{})});
  }
 }
 let best=candidates.sort((a,b)=>a.y-b.y)[0];
 // Of almost-equal high points, prefer room for both talons. A high corner
 // is a less convincing landing than the neighboring broad lid.
 if(eagle&&best)best=candidates.filter(p=>p.y<=best.y+5).sort((a,b)=>b.room-a.room)[0];
 // When a cat is the exposed summit, keep flying instead of seeking a
 // neighboring, lower perch. This also covers rounded ears with no flat edge.
 if(eagle&&best&&catTop<=best.y+7)return null;
 return best;
}
function birdPosition(v){
 if(isEagle(v))return eaglePos(v);
 const a=v.age;
 if(v.mode==='leave'){
  const run=a-.24*(1-Math.exp(-a/.24)),drift=.18*(1-Math.exp(-a/.18));
  const lift=a-.12*(1-Math.exp(-a/.12));
  return [v.x+(v.vx||0)*drift+v.dir*266*run,
          v.y+(v.vy||0)*drift-145*lift+13*ease((a-.52)/.53)-3*Math.sin(a*6)*ease(a/.32)];
 }
 const start=v.dir>0?-50:470;
 if(!v.id)return [start+v.dir*a*95,v.sy+17*Math.sin(a*1.92)+5*Math.sin(a*3.2)];
 if(v.mode==='rest')return [v.x,v.y];
 const p=clamp(a/2.65,0,1),s=1-(1-p)**1.55;
 return [start+(v.x-start)*s,v.sy+(v.y-v.sy)*ease(p)+(-34*Math.sin(p*Math.PI)+6*Math.sin(p*3*Math.PI))*(1-ease((p-.79)/.21))];
}
function flyAway(called=false){
 if(!bird||bird.mode==='leave')return;
 if(isEagle(bird)){releaseEagle(called);return;}
 const [x,y]=birdPosition(bird);
 const dir=bird.mode==='rest'&&Math.abs(x-aim)>6?Math.sign(x-aim):bird.dir;
 const [px,py]=birdPosition({...bird,age:Math.max(0,bird.age-.01)});
 const fromRest=bird.mode==='rest',fold=bird.id?ease((bird.age-1.96)/.69):0;
 bird={...bird,x,y,dir,priorDir:bird.dir,age:0,mode:'leave',vx:100*(x-px),vy:100*(y-py),
       beatTime:fromRest?0:bird.age,fromRest,fold:fromRest?1:fold};
 if(called)sound('chirp',birdStyle());
}
function birdStep(dt){
 const zone=eagleZone();
 if(zone&&!eagleHigh){eagleHigh=true;if(!eagleSeen)birdWait=Math.min(birdWait,2.5);if(bird&&!isEagle(bird))flyAway();}
 else if(!zone)eagleHigh=false;
 if(!bird){
  birdWait-=dt;
  if(birdWait>0||Math.abs(camera-viewGoal)>1||phase!=='aim'||powerMode||goalCount||rocking||score<2||(!free&&!zone&&goalProgress<22)||free&&dark>.52)return;
  if(zone){
   if(netMode&&clockWaiting)return;
   const p=perch(true),dir=Math.random()<.5?-1:1;eagleSeen=true;
   bird={mode:'in',species:'eagle',serial:++serial,age:0,dir,sy:camera+78-extra*.43+Math.random()*35,id:0,...p};
   if(p){const b=bodies.find(o=>o._nid===p.id);if(b){const dx=p.x-b.x,dy=p.y-b.y,c=Math.cos(b.angle),s=Math.sin(b.angle);Object.assign(bird,{rx:dx*c+dy*s,ry:-dx*s+dy*c,bx:b.x,by:b.y,ba:b.angle});}}
   sound('eagle');return;
  }
  const p=Math.random()<.78?perch():null;
  bird={mode:'in',serial:++serial,age:0,dir:Math.random()<.5?-1:1,sy:camera+153-extra*.43+Math.random()*65,id:0,...p};
  return;
 }
 const v=bird;v.age+=dt;
 if(isEagle(v)){eagleStep(dt);return;}
 if(v.mode==='leave'||!v.id){
  if(v.age>(v.mode==='leave'?2.12:5.6)){bird=null;birdWait=eagleHigh?(eagleSeen?32+Math.random()*23:2.5):48+Math.random()*74;}
  return;
 }
 const b=bodies.find(o=>o._nid===v.id);
 if(!b||phase!=='aim'||goalCount||!lastSupport.has(b)||Math.abs(b.w)>.13||
    bodies.some(o=>!o.static&&o.y>v.y-55&&(Math.hypot(o.vx,o.vy)>5||Math.abs(o.w)>.17))){flyAway();return;}
 if(v.mode==='in'){
  if(v.age<2.65)return;
  v.mode='rest';v.age=0;v.bx=b.x;v.by=b.y;v.end=4+Math.random()*4;
 }
 if(v.age>=v.end||Math.hypot(b.x-v.bx,b.y-v.by)>1.8){flyAway();return;}
 const r=rootOf(b),load=flocks[birdStyle()].mass*params.gravity*dt*(1+.85*Math.exp(-v.age*14));
 r.vy+=load*r.invMass;r.w+=(v.x-r.x)*load*r.invI;
}
function respond(){
 if(!bird||bird.mode==='leave'||!netAct())return;
 if(netRemote())emitCommand('aim',{target:'bird',serial:bird.serial});
 else flyAway(true);
}
function chirp(k){
 if(!ac||!flocks[k])return;
 for(let i=0;i<2;i++){
  const o=ac.createOscillator(),g=ac.createGain(),t=ac.currentTime+i*(k===1?.24:.125);
  const f=[1750,610,2240,1070][k]+i*55,L=[.12,.19,.096,.17][k];
  o.type=k===1?'triangle':'sine';o.frequency.setValueAtTime(f,t);
  o.frequency.exponentialRampToValueAtTime(f*1.28,t+L*.32);o.frequency.exponentialRampToValueAtTime(f*(k===1?.68:.9),t+L);
  g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.041,t+.02);g.gain.exponentialRampToValueAtTime(.0001,t+L);
  o.connect(g);g.connect(ac.destination);o.start(t);o.stop(t+L+.01);
 }
}
// Round 5.19: high-air visitor. All capture decisions belong to the current
// physics owner; the departing cargo is only a serialized visual, never a
// second simulated or collidable copy of the stolen object.
const EAGLE_MASS=.32,EAGLE_HOLD=.60,EAGLE_ICE_HOLD=2.0,EAGLE_IN=3.08,EAGLE_LEAVE=2.45;
const EAGLE_SCALE=1.54,EAGLE_FOOT_X=142,EAGLE_FOOT_Y=164;
let eagleHigh=false,eagleSeen=false;
const isEagle=v=>v?.species==='eagle';
// First arrival begins around the middle slopes of Hotaka. Measure the
// actual supported tower, never the camera (players may freely browse).
function eagleZone(){
 if(sceneId()!==3)return false;
 const height=bodies.reduce((h,b)=>!b.bonus&&isNormalPiece(b.type)&&lastSupport.has(b)?Math.max(h,FLOOR-b.minY):h,0);
 return height>=(eagleHigh?165:190);
}
function eagleAllowed(b){
 if(!b||b.static||b.bonus||b.type.kind==='cat'||!isNormalPiece(b.type))return false;
 const r=rootOf(b),parts=r.parts||[b];
 // A souvenir made from several convex parts is still ONE piece. Ice and
 // sticky-ball attachments to any different object prevent lifting.
 if(!parts.some(o=>o.counted)||bonds.some(pair=>pair.some(o=>rootOf(o)===r)))return false;
 return parts.every(o=>!o.static&&!o.bonus&&o.type.kind!=='cat'&&isNormalPiece(o.type)&&(o===b||!!b.structureId&&o.structureId===b.structureId));
}
function eaglePos(v){
 const a=v.age,dir=v.dir;
 if(v.mode==='rest')return [v.x,v.y];
 if(v.mode==='leave'){
  const heavy=!!v.cargo,runT=heavy?.40:.22,liftT=heavy?.29:.12;
  const run=a-runT*(1-Math.exp(-a/runT)),rise=a-liftT*(1-Math.exp(-a/liftT));
  const drift=.16*(1-Math.exp(-a/.16)),bob=Math.sin(a*12)*Math.sin(Math.PI*clamp(a/.62,0,1))*1.7;
  return [v.x+(v.vx||0)*drift+dir*(heavy?218:285)*run,
          v.y+(v.vy||0)*drift-(heavy?129:168)*rise+bob];
 }
 const t=Math.max(0,a-.33),start=dir>0?-84:W+84;
 if(!v.id)return [start+dir*t*112,v.sy+9*Math.sin(t*2)+4*Math.sin(t*4)];
 const u=clamp(t/(EAGLE_IN-.33),0,1),p=u*(2-u);
 return [start+(v.x-start)*p,v.sy+(v.y-v.sy)*ease(u)-35*Math.sin(Math.PI*u)**2];
}
function releaseEagle(called=false,cargo=null){
 const v=bird,[x,y]=birdPosition(v),[px,py]=birdPosition({...v,age:Math.max(0,v.age-.01)});
 const rest=v.mode==='rest',fold=1-eagleOpen(v);
 // Keep the heading at liftoff to avoid a flip underneath the cargo.
 bird={...v,x,y,age:0,mode:'leave',fold,fromRest:rest,vx:rest?0:(x-px)*100,vy:rest?0:(y-py)*100,beatTime:rest?0:v.age};
 if(cargo)bird.cargo=cargo;
 if(called)sound('eagle',1);
}
function takeEagle(v,b){
 if(!eagleAllowed(b)){releaseEagle();return;}
 const dead=rootOf(b).parts?.slice()||[b],lead=dead.find(o=>!o.type.assemblyArt||o.type.assemblyLead)||b;
 const type=lead.type.assemblyArt||lead.type,pose=lead.type.assemblyArt?assemblyCenter(lead):lead;
 const cargo={type:typeId(type),dx:pose.x-v.x,dy:pose.y-v.y,angle:pose.angle,ids:dead.map(idOf)};
 // Store the exact pickup pose before unlinking. Leave score history/reward
 // history intact; only the current number of surviving toys is reduced.
 releaseEagle(false,cargo);
 clearGesture();stopHold();cancelPower();clearCountdown();
 score=Math.max(0,score-dead.filter(o=>o.counted).length);
 breakBonds(dead);bodies=bodies.filter(o=>!dead.includes(o));lastSupport=new Set([...lastSupport].filter(o=>!dead.includes(o)));
 if(dead.includes(hoverBody))hoverBody=null;
 beginPowerAction();message('小心失去支撐！','danger');updateUI();
}
function eagleStep(dt){
 const v=bird;
 if(v.mode==='leave'||!v.id){
  if(v.age>(v.mode==='leave'?(v.cargo?EAGLE_LEAVE:2.15):5.78)){
   bird=null;birdWait=32+Math.random()*23;
  }
  return;
 }
 const b=bodies.find(o=>o._nid===v.id);
 // No stealing while another object is falling, an operation is being
 // resolved, a goal is being confirmed or the current player is unavailable.
 const frozen=!!(b&&!unfrozen(b));
 if(!b||b.type.kind==='cat'||!eagleZone()||!(phase==='aim'||phase==='resolve'&&frozen)||goalCount||lossPending||!lastSupport.has(b)||
    (netMode&&clockWaiting)){releaseEagle();return;}
 const r=rootOf(b);
 if(v.mode==='in'){
  if(Math.hypot(r.vx,r.vy)>10||Math.abs(r.w)>.19||Math.hypot(b.x-v.bx,b.y-v.by)>10){releaseEagle();return;}
  const c=Math.cos(b.angle),s=Math.sin(b.angle);v.x=b.x+c*v.rx-s*v.ry;v.y=b.y+s*v.rx+c*v.ry;
  v.tilt=clamp((v.surface||0)+b.angle-v.ba,-.35,.35);
  if(v.age<EAGLE_IN)return;
  v.mode='rest';v.age=0;v.bx=b.x;v.by=b.y;v.ba=b.angle;v.surface=v.tilt;
  const dx=v.x-b.x,dy=v.y-b.y;
  v.rx=dx*c+dy*s;v.ry=-dx*s+dy*c;
 }
 // Feet follow the surface, rather than hover when the bird's own weight
 // tips the toy slightly. Depart immediately on a genuine loss of footing.
 const c=Math.cos(b.angle),s=Math.sin(b.angle);
 v.x=b.x+c*v.rx-s*v.ry;v.y=b.y+s*v.rx+c*v.ry;v.tilt=clamp((v.surface||0)+b.angle-v.ba,-.35,.35);
 if(Math.hypot(b.x-v.bx,b.y-v.by)>12||Math.abs(b.angle-v.ba)>.32||
    Math.hypot(r.vx,r.vy)>32||Math.abs(r.w)>.55){releaseEagle();return;}
 if(frozen){
  if(v.age>=EAGLE_ICE_HOLD){releaseEagle();return;}
 }else if(v.age>=EAGLE_HOLD){takeEagle(v,b);return;}
 const load=EAGLE_MASS*params.gravity*dt*(1+.85*Math.exp(-v.age*14));
 r.vy+=load*r.invMass;r.w+=(v.x-r.x)*load*r.invI;
}
// Round 5.20 - a purely visual rig, using the exact existing world/talon anchor.
// Span, wrist bend, tail spread and body attitude are evaluated from the wire
// clock, so neither a new random number nor a physics update is needed.
const eagleParts={};
for(const [n,k] of ['head','body','fold','wing','under','feet','tail'].entries()){eagleParts[k]=preloader.add(new Image(),'./assets/eagle-'+k+'.webp',[3],k==='feet'?8.5:20+n);}
function eagleOpen(v){
 const a=v.age;
 if(v.mode==='rest')return .54*(1-ease(a/.25));
 if(v.mode==='leave')return 1-(v.fold||0)*(1-ease(a/(v.cargo?.32:.23)));
 // Wide braking wings stay extended until just before touchdown.
 return v.id?1-.46*ease((a-2.91)/(EAGLE_IN-2.91)):1;
}
function eaglePose(v){
 const a=v.age,rest=v.mode==='rest',leave=v.mode==='leave',heavy=!!v.cargo;
 const open=eagleOpen(v);
 const t=leave?(v.beatTime||0)+a:a;
 const approach=(!rest&&!leave&&v.id)?ease((a-2.08)/.79):0;
 const brake=rest?1-ease(a/.25):leave&&v.fromRest?clamp((1-(v.fold||0))/.54,0,1)*(1-ease(a/.22)):approach;
 // Two to three strong strokes, then a sustained glide. Slow the stroke
 // amplitude rather than shrinking the entire wing during a glide.
 const burst=rest?0:leave?(v.fromRest||heavy?1:.72+.28*ease(a/.38)):1-.93*ease((Math.max(0,a-.33)-.74)/.45);
 const cycles=leave&&v.fromRest?1.92:1.88;
 const phase=t*cycles*2*Math.PI-.4;
 const amplitude=burst*(1-.84*brake)*open*(leave&&v.fromRest?ease(a/.12):1);
 const drive=Math.sin(phase)*amplitude,tip=Math.sin(phase-.75)*amplitude;
 const leg=rest||heavy?1:leave?(v.fromRest?1:(v.fold||0))*(1-ease(a/.48)):ease((a-2.30)/.60)*(v.id?1:0);
 const upright=rest?1:leave?(v.fromRest?1-ease(a/.45):0):ease((a-2.14)/.94)*(v.id?1:0);
 const crouch=rest?2.35*Math.sin(a*14)*Math.exp(-a*8)+.16*Math.sin(a*5):leave&&v.fromRest?1.4*Math.sin(Math.PI*clamp(a/.30,0,1)):0;
 const pitch=rest?(v.tilt||0)*.58-.17*brake:leave?-(heavy?.16:.27)*ease(a/.36)*Math.exp(-a*.65)-.17*brake+(v.fromRest?(v.tilt||0)*.58*(1-ease(a/.30)):0):-.09*drive-.17*brake;
 const pose={open,drive,tip,phase,amplitude,leg,upright,brake,crouch,pitch,grip:rest?ease((a-.62)/.45):heavy?1:0};
 // Shooing a bird mid-brake must not snap its neck, claws or tail to a
 // distant takeoff pose; interpolate from the actual previous approach.
 if(leave&&!v.fromRest&&a<.24){
  const before=eaglePose({...v,mode:'in',age:v.beatTime||0,cargo:null}),m=ease(a/.24);
  for(const k of ['drive','tip','amplitude','leg','upright','brake','crouch','pitch'])pose[k]=before[k]*(1-m)+pose[k]*m;
 }
 return pose;
}
// Approved 5.25 transparent cel atlas. Feet share the simulated world anchor.
const eagleCels525=Array.from({length:5},(_,i)=>preloader.add(new Image(),'./assets/eagle525-'+i+'.webp',[3],9+i));
function eagleFrame525(v){
 const a=v.age;
 if(v.mode==='rest')return 96+Math.min(43,Math.floor(a*40));
 if(v.mode==='in'){
  if(!v.id){const f=Math.floor(a*31);return f<43?f:43+((f-43)%19);}
  return Math.min(95,Math.floor(a/EAGLE_IN*96));
 }
 if(!v.fromRest){
  const prior=eagleFrame525({...v,mode:'in',age:v.beatTime||0});
  // An interrupted approach first reverses its own open/landing cels,
  // rather than popping straight from the folded wing to full span.
  if(prior>=34){
   const reverseTime=(prior-34)/60;
   if(a<reverseTime)return Math.max(34,prior-Math.floor(a*60));
   return 150+((16+Math.floor((a-reverseTime)*31))%18);
  }
  return 150+((prior+Math.floor(a*31))%18);
 }
 return 140+Math.min(63,Math.floor(a/(v.cargo?EAGLE_LEAVE:2.15)*64));
}
function eagleSway(v){return v.cargo ? .15*Math.sin(v.age*5.6)*ease(v.age/.26)*Math.exp(-v.age*.42):0;}
function drawEagle525(c,v){
 const f=eagleFrame525(v),img=eagleCels525[Math.floor(f/48)];
 if(!img?.naturalWidth)return false;
 const w=224,h=224,heavy=!!v.cargo;
 // The approved cel's actual toe tips end near y=165, not the old y=169.
 // Correct contact at touchdown; gradually blend the airborne anchor only
 // before landing/after an empty takeoff. The grip stays fixed under cargo.
 const contact=heavy||v.mode==='rest'?1:v.mode==='in'&&v.id?ease((f-86)/9):v.mode==='leave'&&v.fromRest?1-ease(v.age/.45):v.mode==='leave'&&v.id?ease(((v.beatTime||0)/EAGLE_IN*96-86)/9)*(1-ease(v.age/.45)):0;
 const anchorY=169+(EAGLE_FOOT_Y-169)*contact;
 const tilt=(v.tilt||0)*contact*v.dir+eagleSway(v);
 c.save();c.rotate(tilt);c.translate(-EAGLE_FOOT_X/2,-anchorY/2);c.scale(.5,.5);
 const cel=()=>c.drawImage(img,(f%8)*w,Math.floor(f%48/8)*h,w,h,0,0,w,h);
 if(heavy){
  // Use the original sculpted gripping talons as a separate foreground
  // contact rig. Their upper shins overlap the belly; claws overlap the
  // cargo's real upper edge. Preserve every approved wing/tail/head cel.
  if(eagleParts.feet.naturalWidth)c.drawImage(eagleParts.feet,117,130,50,44);
  else for(const x of [128,151]){line(c,[[x,139],[x,159],[x+8,166]],'#c89442',6);line(c,[[x+8,166],[x+9,171]],'#65482e',3.5);}
  if(f>=140&&f<=153){
   // Remove only the baked feet during the original tuck sequence;
   // the new gripping talons remain visible for the whole carry.
   const cap=[152,152,152,152,152,152,152,150,148,146,144,141,140,140][f-140];
   c.save();c.beginPath();c.rect(0,0,224,224);c.rect(116,cap,65,224-cap);c.clip('evenodd');cel();c.restore();
  }else cel();
 }else cel();
 c.restore();return true;
}
function drawEagle(v){
 const a=v.age,[x,wy]=birdPosition(v),y=wy-camera,rest=v.mode==='rest',leave=v.mode==='leave',heavy=!!v.cargo;
 const p=eaglePose(v),{open,drive,tip,phase,amplitude,leg,upright,brake,crouch,pitch,grip}=p;
 // The load stays anchored to the exact simulated contact coordinate.
 if(heavy){
  const piece=wireTypes[v.cargo.type],sway=eagleSway(v);
  if(piece){ctx.save();ctx.translate(x,y);ctx.rotate(sway*v.dir);art(ctx,piece,v.cargo.dx,v.cargo.dy,v.cargo.angle);ctx.restore();}
 }
 const scale=EAGLE_SCALE;
 // Keep the tappable region around the actual animal, never a whole wing-tip
 // rectangle over the toys. The existing power/aim priority is unmodified.
 if(!leave&&(rest||a>=.33)){const ratio=scale/1.14;visitorHit={x,y:y-(rest?34:32)*ratio,w:(rest?72:100)*ratio,h:(rest?67:80)*ratio,eagle:true};}
 const c=ctx;c.save();c.translate(x,y);c.scale(v.dir*scale,scale);
 if(drawEagle525(c,v)){c.restore();return;}
 const assets=Object.values(eagleParts).every(i=>i.naturalWidth);
 if(!assets){ // Even if a new art file is delayed, the bird remains visible.
  c.fillStyle='#704525';ellipse(c,-3,-19,21,13,'#704525');ellipse(c,13,-30,11,10,'#b37b3f');
  ellipse(c,17,-32,2.5,2.5,'#231b1d');fillShape(c,[[21,-31],[30,-29],[25,-24],[21,-27]],'#d89e46');
  c.restore();return;
 }
 const img=(k,x,y,w,h)=>c.drawImage(eagleParts[k],x,y,w,h);
 // Feet reach out before landing, trail/tuck on launch, and exactly meet the
 // surface when perched or holding a carried object.
 const reach=!rest&&!leave&&v.id?5*Math.sin(Math.PI*ease((a-2.26)/.82)):0;
 c.save();c.translate(-4+6*leg+reach,-2.1-12*(1-leg));c.rotate((1-leg)*.45-.09*grip);
 c.scale(.68+.32*leg-.10*grip,.72+.28*leg);
 img('feet',-10,-12.8,20,15);c.restore();
 const bob=drive*(1-upright)*1.5,bodyY=-19-9*upright-4.5*brake+crouch+bob;
 c.translate(0,bodyY);c.rotate(pitch);
 // Independent long tail, always visible. Fan the tail for low-speed braking,
 // then narrow it in cruise; nothing changes the world collision geometry.
 c.save();c.translate(-20,4);c.rotate(-.16-.14*upright+.19*brake+.10*drive);
 const tailSpan=36+6*(1-upright)+4*brake,tailChord=11+9*brake+2*open;
 img('tail',-tailSpan+3,-tailChord*.50,tailSpan,tailChord);c.restore();
 // The long wing sprite is sectioned into contiguous strips. The wrist and
 // primaries lag the shoulder via a continuous curve, not rigid rotation.
 // Both projected wings have distinct, physically legible silhouettes.
 function wing(far){
  if(open<.015)return;
  const rootX=-5,rootY=-5;
  const stroke=Math.sin(phase-(far?.27:0))*amplitude;
  const lag=Math.sin(phase-(far?.94:.73))*amplitude;
  // The far wing is foreshortened behind the neck on the downstroke.
  const span=(far?49*(1-.43*ease((-stroke-.10)/.70)):65)*(.39+.61*open)*(1-.15*Math.abs(stroke));
  const ang=far?(-.63-.72*stroke-.13*brake):(.15+.87*stroke+.23*brake);
  const vx=far?Math.cos(ang):-Math.cos(ang),vy=far?Math.sin(ang):-Math.sin(ang);
  const bend=(lag-stroke)*12*open;
  const chord=(far?25:30)*(.55+.45*open);
  const im=eagleParts[far?'under':'wing'];
  const iw=im.naturalWidth,ih=im.naturalHeight;
  // Sprite is left tip/right root. Its root (approximately 40% down the
  // sheet) is overlaid on the shoulder to hide the seam.
  const anchorY=ih*.36,N=7;
  const pt=t=>[rootX+vx*span*t,rootY+vy*span*t+bend*t*t];
  c.save();c.globalAlpha=ease(open/.18);
  // Chord vector follows wing sweep but is vertically foreshortened:
  // this makes a broad open wing, not a second tail stuck to the back.
  const nx=far?-vy:vy,ny=far?vx:-vx;
  const cx=(nx*.92+(far?-.06:.05))*chord,cy=(ny*.88+.12)*chord;
  for(let j=N-1;j>=0;j--){
   const t0=j/N,t1=(j+1)/N,pp=pt(t0),qq=pt(t1);
   const sx=iw*(1-t1),sw=iw/N;
   const ax=(pp[0]-qq[0])/sw,ay=(pp[1]-qq[1])/sw,bx=cx/ih,by=cy/ih;
   c.save();
   c.transform(ax,ay,bx,by,qq[0]-bx*anchorY,qq[1]-by*anchorY);
   // Adjacent strips overlap by a subpixel to prevent any transparent seams.
   const pad=Math.min(.65,iw-sx-sw);
   c.drawImage(im,sx,0,sw+pad,ih,0,0,sw+pad,ih);c.restore();
  }
  c.restore();
 }
 wing(true);
 // Keep the exact approved sculpted head, body, folded coverts and feet.
 img('body',-35,-14,53,36);
 if(open<.99){c.save();c.globalAlpha=1-ease((open-.10)/.89);c.translate(-5,0);c.rotate(.11+.06*grip);
  img('fold',-21,-11,33,24);c.restore();}
 wing(false);
 // In flight the neck reaches forward; on touchdown it rises back into
 // the characteristic upright head shape. Head is drawn above wing roots.
 c.save();c.translate(16-5.5*upright,-6-6.5*upright);
 c.rotate((1-upright)*.22+ (rest?.055*Math.sin(a*5.4)-.065*grip:.03*drive));
 img('head',-13,-17,29,28);
 if(rest&&a>.40&&a<.50){ellipse(c,6.2,-7.8,2.25,1.9,'#8a562f');line(c,[[4.6,-7.7],[7.8,-7.4]],'#38271f',.65);}
 c.restore();c.restore();
}

// Pixel rectangles in the transparent, disassembled bird sheet: head, body, coverts.
// Destinations share one leg anchor and shoulder. The wing stroke is still articulated.
const birdSheet=new Image();birdSheet.src='./assets/birds53.webp';
const parts53=[
 [[40,66,292,236],[390,62,457,259],[907,83,314,198],218,163,'#fff6db'],
 [[29,372,317,242],[385,364,471,269],[910,389,328,209],216,476,'#494557'],
 [[25,676,282,240],[327,668,539,268],[920,696,313,208],213,792,'#e6dbcf'],
 [[28,972,316,235],[385,965,472,262],[902,985,328,207],212,1068,'#eae1d6']
];
function drawPlumage(c,k,a,beat,open,resting){
 const [head,body,wing,eyeX,eyeY,lid]=parts53[k];
 const width=k===2?52:44;
 // Rotate the tail around its root. The rounded torso overlaps the joint.
 const tail=k===2?17:8,x=17-width,hinge=x+tail;
 c.save();c.translate(hinge,1);c.rotate(.085*beat+.075*Math.sin(a*3)-.04);
 c.drawImage(birdSheet,body[0],body[1],body[2]*(tail+1)/width,body[3],-tail,-13,tail+1,25);
 c.restore();
 const left=(tail-1)/width;
 c.drawImage(birdSheet,body[0]+left*body[2],body[1],(1-left)*body[2],body[3],hinge-1,-12,width-tail+1,25);
 c.save();c.translate(9.5,-8.6);if(resting)c.rotate(.22*Math.sin(a*3)*Math.sin(a*1.6));
 const hw=[26,29,25,29][k],hh=21.7;
 c.drawImage(birdSheet,...head,-11.4,-hh*.5,hw,hh);
 if(resting&&a%2.9>2.77){
  const ex=(eyeX-head[0])*hw/head[2]-11.4,ey=((eyeY-head[1])/head[3]-.5)*hh;
  ellipse(c,ex,ey,2.42,2.46,lid);
  c.beginPath();c.moveTo(ex-1.95,ey);c.quadraticCurveTo(ex,ey+1.76,ex+1.95,ey);
  c.strokeStyle='#282331';c.lineWidth=.85;c.lineCap='round';c.stroke();
 }
 c.restore();
 // Folded coverts cast a short contact shadow along their lower edge.
 c.save();c.translate(-5,-.9);c.rotate(.13+.035*Math.sin(a*3)+.22*open);
 c.globalAlpha=1-.8*open;c.shadowColor='#291d3270';c.shadowOffsetY=1.35;c.shadowBlur=1.9;
 c.drawImage(birdSheet,...wing,-12,-6.2,22,13.2);c.restore();
}

function visit(){
 visitorHit=null;if(!bird||browsing()||terminal())return;
 if(isEagle(bird)){drawEagle(bird);return;}
 const v=bird,k=birdStyle(),pl=flocks[k],a=v.age,[x,wy]=birdPosition(v);
 const resting=v.mode==='rest',takeoff=v.mode==='leave',landing=v.mode==='in'&&v.id?ease((a-1.96)/.69):0;
 const launch=ease(a/.155),fold=v.fold??1;
 const open=resting?0:takeoff?1-(1-launch)*ease((fold-.72)/.28):1-ease((landing-.72)/.28);
 const beatT=takeoff?(v.beatTime||0)+a+.024*ease(a/.32):a;
 const glide=k===3&&!landing&&!resting?ease(.45+Math.sin(beatT*3.6))*(takeoff?(v.fromRest?0:1-launch):1):0;
 const phaseA=beatT*pl.rate*2*Math.PI,beat=Math.sin(phaseA)*(1-glide)*open,y=wy-camera-beat*1.2;
 if(!takeoff)visitorHit={x,y:y-17*pl.scale,w:46,h:42};
 const turn=takeoff&&v.priorDir&&v.priorDir!==v.dir?ease(a/.13):1;
 ctx.save();ctx.translate(x,y);ctx.scale((turn<.5?-1:1)*v.dir*pl.scale*(1-.45*Math.sin(turn*Math.PI)),pl.scale);
 const c=ctx;
 function clay(x,y,rx,ry,lit,base){
  const grad=c.createRadialGradient(x-rx*.24,y-ry*.44,.1,x,y,Math.max(rx,ry)*1.06);
  grad.addColorStop(0,lit);grad.addColorStop(1,base);ellipse(c,x,y,rx,ry,grad);
 }
 const leg=resting?1:takeoff?fold*(1-ease(a/.21)):landing;
 for(const off of [-5,4]){
  line(c,[[off,-9],[off-.6,-3.5],[off-4+leg*5,-4+4*leg]],k===1?'#534352':'#855837',1.34);
  if(leg>.7)line(c,[[off-1.8,.12],[off+1,-.32],[off+3.7,.1]],k===1?'#534352':'#956443',1.38);
 }
 const tuck=resting?2.2*Math.sin(a*14)*Math.exp(-a*9)+.34*Math.sin(a*4):takeoff&&v.fromRest?1.2*Math.sin(Math.PI*clamp(a/.13,0,1)):0;
 c.translate(0,-16+tuck);c.rotate(takeoff?-.38*launch*Math.exp(-a*1.35)+.035*beat:resting?0:.035*beat-.16*Math.sin(Math.PI*landing));
 function wing(far){
  if(open<.01)return;
  // Shoulder, wrist and splayed primaries lag one another during the upstroke.
  const side=far?1:-1,reach=(k===3?1.39:k===1?1.13:1)*open;
  const up=(beat*.87+.13+glide*.18),tip=Math.sin(phaseA-.77)*(1-glide);
  c.save();c.translate(-3,0);c.scale(side*reach*(far?.54:1),reach*(far?.93:1));
  const wx=11+6*(1-Math.abs(up)),wY=-up*18;
  const endY=wY-tip*14-4,ex=wx+13-3*Math.abs(tip);
  c.beginPath();c.moveTo(-6,0);c.quadraticCurveTo(1,wY-7,wx,wY-6);
  c.quadraticCurveTo(ex-6,endY-4,ex,endY);
  for(let j=0;j<4;j++){
   const bx=ex-4*(j+1),by=endY+(wY-endY)*(j+1)/4+5+j*.95;
   c.quadraticCurveTo(bx+3,by+3,bx,by);
  }
  c.quadraticCurveTo(3,8,-6,4);c.closePath();
  const tones=[['#d1d854','#a3ad35','#68742c'],['#696885','#464565','#292632'],['#f2e9dc','#88756a','#433a3b'],['#e9edf6','#aebaca','#49454d']][k];
  const g=c.createLinearGradient(0,-6,ex,endY+5);
  tones.forEach((v,i)=>g.addColorStop([0,.57,1][i],v));
  c.fillStyle=far?pl.shade:g;c.fill();c.clip();
  // Three overlapping feather vanes follow the moving wrist and primaries.
  if(!far)for(let j=0;j<3;j++){
   const t=.96-j*.17,tx=ex*t,ty=endY*t+wY*(1-t)+3+j*2;
   c.beginPath();c.moveTo(1,1+j);c.quadraticCurveTo(wx,wY+j*3,tx,ty);
   c.quadraticCurveTo(tx-1,ty+3.5,1,1+j);
   c.fillStyle=j===0?'#fffbec38':'#30203d23';c.fill();
  }
  c.restore();
 }
 wing(true);
 if(birdSheet.naturalWidth){
  drawPlumage(c,k,a,beat,open,resting);wing(false);ctx.restore();return;
 }
 // Retain a fully animated lightweight fallback if the sheet cannot be decoded.
 c.save();c.translate(-11,3);c.rotate(-.24+.11*beat+.13*Math.sin(a*3));clay(k===2?-10:-6,0,k===2?17:11,4,pl.shade,'#373444');c.restore();
 clay(0,0,16,12.6,pl.back,pl.shade);clay(4,4,11.5,8.8,pl.belly,k===1?'#252635':k===0?'#b9b46a':'#c9c5bb');
 c.save();c.translate(10,-8);if(resting)c.rotate(.22*Math.sin(a*3)*Math.sin(a*1.6));
 const beak=k===1?20:k===3?19:15;
 c.beginPath();c.moveTo(7,-2);c.quadraticCurveTo(beak,-4,beak,2);c.lineTo(7,3);c.fillStyle=pl.bill;c.fill();
 clay(0,0,10.3,10.2,pl.back,k===1?'#222539':k===0?'#809548':'#ddd9cc');
 if(!(resting&&a%2.9>2.77)){
  if(k===0||k===1)ellipse(c,3,-1,k===0?4.6:3.35,k===0?4.6:3.35,k===0?'#fff9da':'#8994b0');
  ellipse(c,3,-1,2.9,3.1,'#201b25');ellipse(c,3.8,-2,.94,.94,'white');
 }else line(c,[[.5,-1],[5.5,-.5]],'#413637',1.3);
 c.restore();
 if(open<.9){c.save();c.globalAlpha=1-ease(open/.9);c.translate(-6,1);c.rotate(-.38);clay(0,0,11,5.7,k===1?'#565f7f':pl.back,pl.shade);c.restore();}
 wing(false);ctx.restore();
}

let happy=null,petReady=0,idleAt=80,lastCry=-10,purr=null;
const eyes=[[138.5,232.5,227.4],[498,590.5,227.5],[855,947,227.5],,,,,,[139,234,873.7],[498.5,595.6,873.7],[853.5,949.6,874],[1217.5,1312.6,872.1]];
const eyeTiming=new WeakMap();
function voice(index,volume=.16,speed=1){
 const p=pieces[index],clip=p&&clips['daily-'+p.voice];
 if(!clip||!unlockAudio())return;
 const src=ac.createBufferSource(),g=ac.createGain();src.buffer=clip;src.playbackRate.value=speed;
 g.gain.value=volume;src.connect(g);g.connect(ac.destination);src.start();
}
function warnFall(list,support){
 if(skyTime-lastCry<2)return;
 const b=list.find(o=>o.type.voice&&o.counted&&!o.cried&&!support.has(o)&&o.vy>110&&
 (o.maxX<base.minX-5||o.minX>base.maxX+5||o.minY>FLOOR+9));
 if(b){lastCry=skyTime;b.cried=true;sound('startle',pieces.indexOf(b.type));}
}
// B2. Pre-rendered cyclic synthesis, mono PCM16 at 16 kHz.
let purrClip;
function purrBuffer(context){
 if(purrClip)return purrClip;
 const bytes=atob(NEKO_PURR_B2);
 const clip=context.createBuffer(1,bytes.length/2,16000),out=clip.getChannelData(0);
 for(let i=0,j=0;i<out.length;i++,j+=2){
  const n=bytes.charCodeAt(j)|(bytes.charCodeAt(j+1)<<8);
  out[i]=(n<<16>>16)/32768;
 }
 return purrClip=clip;
}
// Reuse B2 at its native pitch. Each phrase starts at a quiet breath
// boundary. A separate touch gain lets the hand end a phrase smoothly.
function scheduleBreath(loop){
 if(purr!==loop||ac.state!=='running'||ac.currentTime>loop.until)return;
 const {buffer,g}=loop;
 const t=ac.currentTime;
 const choose=(a,b)=>a+Math.random()*(b-a);
 const breaths=[0,.98,2.12,3.02,4.22,5.28,6.4];
 const index=(loop.last+1+Math.floor(Math.random()*5))%6;
 loop.last=index;
 const start=breaths[index],length=breaths[index+1]-start;
 const extra=Math.random()<.33;
 const duration=extra?length+choose(.56,.93):length*choose(.86,1);
 const gap=choose(.035,.16)+(Math.random()<.24?.16:0);
 const src=ac.createBufferSource(),env=ac.createGain(),peak=choose(.86,1.06);
 src.buffer=buffer;src.loop=true;src.connect(env);env.connect(g);
 env.gain.setValueAtTime(0,t);env.gain.linearRampToValueAtTime(peak,t+.075);
 env.gain.setValueAtTime(peak,t+duration-.17);env.gain.linearRampToValueAtTime(0,t+duration);
 src.start(t,start);src.stop(t+duration+.005);loop.src=src;
 loop.next=t+duration+gap;
 loop.breathTimer=setTimeout(()=>scheduleBreath(loop),1000*(duration+gap));
}
function rumble(){
 if(!unlockAudio())return;
 const t=ac.currentTime;
 if(!purr){
  const g=ac.createGain();g.gain.value=0;g.connect(ac.destination);
  purr={g,buffer:purrBuffer(ac),last:Math.floor(Math.random()*6),next:0,until:0};
 }
 const {g}=purr;
 purr.until=t+.45;
 if(t>=purr.next){
  clearTimeout(purr.breathTimer);scheduleBreath(purr);
 }
 if(g.gain.cancelAndHoldAtTime)g.gain.cancelAndHoldAtTime(t);
 else{const v=g.gain.value;g.gain.cancelScheduledValues(t);g.gain.setValueAtTime(v,t)}
 g.gain.setTargetAtTime(.153,t,.082);g.gain.setTargetAtTime(0,purr.until,.14);
 clearTimeout(purr.timer);purr.timer=setTimeout(discardLoop,1450);
}
function strokeCat(t,e){
 const b=t.body;if(!b?.type.voice||!b.counted||!bodies.includes(b)||powerMode||goalCount||!unfrozen(b))return;
 const p=pointer(e);if(polyDistance(p.x,p.y+lens(),b.verts)>5){t.petStart=null;return;}
 const now=performance.now();
 if(t.petted){
  if(happy?.b===b&&Math.hypot(e.clientX-t.petX,e.clientY-t.petY)>3){
   t.petX=e.clientX;t.petY=e.clientY;happy.until=now+780;
   if(now-happy.time>510)rumble();
  }
  return;
 }
 const dx=e.clientX-t.x,dy=e.clientY-t.y;
 if(!t.petStart){if(Math.hypot(dx,dy)>12)t.petStart=[dx,dy];return;}
 const [x,y]=t.petStart;
 if(x*dx+y*dy>x*x+y*y){t.petStart=[dx,dy];return;}
 if((x*(x-dx)+y*(y-dy))/Math.hypot(x,y)<11||now<petReady)return;
 t.petted=true;t.petX=e.clientX;t.petY=e.clientY;happy={b,time:now,until:now+1100};petReady=now+1100;
 if(unlockAudio())voice(pieces.indexOf(b.type),.34);
}
function face(){
 if(!terminal()&&!browsing()&&skyTime>idleAt&&phase==='aim'&&!happy){
  idleAt=skyTime+65+Math.random()*84;
  const cats=bodies.filter(b=>b.type?.voice&&b.counted&&unfrozen(b)&&b.y-camera<H&&b.y-camera>-extra);
  if(cats.length){const b=cats[Math.floor(Math.random()*cats.length)];voice(pieces.indexOf(b.type),.105,.96);b.chat=skyTime;}
 }
 if(!happy)return;
 const {b,time,until}=happy,now=performance.now(),t=Math.min(1,(now-time)/1100);
 if(now>=until||!bodies.includes(b)||!unfrozen(b)){happy=null;return;}
 ctx.save();ctx.translate(b.x,b.y);ctx.globalAlpha=Math.min(1,t*10,(until-now)/200);
 ctx.translate(10,-b.type.artBounds[3]*.58-14*t+1.6*Math.sin(skyTime*5));ctx.scale(.8+.22*Math.sin(t*5),.8+.22*Math.sin(t*5));
 ctx.beginPath();ctx.moveTo(0,7);ctx.bezierCurveTo(-18,-3,-6,-12,0,-5);ctx.bezierCurveTo(6,-12,18,-3,0,7);ctx.fillStyle='#ed7891';ctx.fill();ctx.strokeStyle='#fff5df';ctx.lineWidth=1.5;ctx.stroke();ctx.restore();
}
function expression(p,x,y,angle,b){
 if(!p.voice||!atlas.naturalWidth||b&&!unfrozen(b))return;
 const index=pieces.indexOf(p),key=b||p,now=performance.now();
 let state=eyeTiming.get(key);
 if(!state){state={next:skyTime+1+Math.random()*(b?17:4)};eyeTiming.set(key,state);}
 const u=skyTime-state.next;
 if(u>.32)state.next=skyTime+(b?9:3)+Math.random()*(b?20:4);
 const smile=b&&happy?.b===b&&happy.until>now;
 const hit=b?now-(landingFx.get(b._nid)??-300):500;
 const blink=smile?Math.min(ease((now-happy.time)/95),ease((happy.until-now)/140)):
 hit<190?Math.sin(hit/190*Math.PI):u>=0&&u<.28?Math.min(ease(u/.085),ease((.28-u)/.14)):0;
 const look=b?clamp(b.vx/46+Math.sin(angle)*1.5,-1,1):Math.sin(skyTime*2.5)*ease((Math.sin(skyTime*1.2)-.5)*2);
 const wide=b&&Math.abs(b.vy)>105?1.14:1;
 const chat=b&&skyTime-b.chat<.55;
 if(blink<.01&&Math.abs(look)<.12&&wide===1&&!chat)return;
 const [l,top,w,h]=p.artBounds,[cx,cy,cw,ch]=crop[index],[a,d,ey]=eyes[index];
 ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.translate(l-1,top-5);ctx.scale((w+2)/cw,(h+6)/ch);ctx.translate(-cx,-cy);
 for(const ox of [a,d]){
  ctx.save();ctx.beginPath();ctx.ellipse(ox,ey,16,16.5,0,0,Math.PI*2);ctx.clip();
  // Blend the actual fur directly above and below each bead, without replacing the rest of the face.
  for(let j=-16;j<=16;j+=2){
   const yy=Math.floor(ey+j);
   ctx.drawImage(atlas,ox-17,ey-21+j*.31,34,2,ox-17,yy,34,2.1);
   ctx.globalAlpha=ease((j+8)/18);
   ctx.drawImage(atlas,ox-17,ey+21+j*.31,34,2,ox-17,yy,34,2.1);ctx.globalAlpha=1;
  }
  ctx.translate(ox+look*2.2*(1-blink),ey);
  if(blink<.88){
   ctx.save();ctx.scale(wide,wide*(1-.84*blink));
   ctx.beginPath();ctx.ellipse(0,0,14,14,0,0,Math.PI*2);ctx.clip();
   ctx.drawImage(atlas,ox-15,ey-15,30,30,-15,-15,30,30);ctx.restore();
  }
  if(blink>.54){
   ctx.globalAlpha=ease((blink-.54)/.34);ctx.beginPath();ctx.moveTo(-12,2);
   ctx.quadraticCurveTo(0,smile?-12:8,12,2);ctx.strokeStyle=p.voice==='black'?'#e8ba70':'#55352c';ctx.lineWidth=5.4;ctx.lineCap='round';ctx.stroke();
  }
  ctx.restore();
 }
 if(chat)ellipse(ctx,(a+d)/2,ey+19,6,2+5*Math.abs(Math.sin((skyTime-b.chat)*13)),'#583731');
 ctx.restore();
}

// Two registered, opaque views. The game surface is always covered before sprites are drawn.
const scenery=(()=>{
 const smooth=ease, images={},keys=[['fuji',850,parallax[0]],['village',950,parallax[1]],['sakura',600,parallax[2]]];
 const layers=['','-sunset','-moon'];
 let revision=0,warming=false;
 const invalidate=()=>{revision++};
 // At most two active exposures. Keep a sky and the three perspective planes
 // at display density so a moving camera never needs to scale artwork.
 const views=[{},{}];
 function release(){
  for(const v of views)if(v.surface&&v.surface.width>1){
   v.tiles.width=v.surface.width=1;v.stamp='';v.pos=-1;
  }
 }
 function load(key,attempt=0){
  const img=new Image();
  img.onload=()=>{images[key]=img;invalidate()};
  img.onerror=()=>{if(attempt<2)setTimeout(()=>load(key,attempt+1),750*(attempt+1))};
  img.src='./assets/'+key+'.webp'+(attempt?'?retry='+attempt:'');
 }
 for(const [key] of keys)load(key);
 // Day remains eager. Dusk and night join the same one-at-a-time
 // preloader, so they cannot compete with a destination/atlas burst.
 let nightOrder=30;
 for(const suffix of layers.slice(1))for(const [key] of keys){
  const name=key+suffix;preloader.add(new Image(),'./assets/'+name+'.webp',[0],nightOrder++,img=>{images[name]=img;invalidate()});
 }
 canvas.addEventListener('contextrestored',invalidate);
 window.addEventListener('pageshow',invalidate);
 document.addEventListener('visibilitychange',invalidate);
 function view(i,d,h){
  const v=views[i%2],high=h*2,wide=W*2;
  if(!v.surface){
   v.surface=document.createElement('canvas');
   v.tiles=document.createElement('canvas');
   for(const pic of [v.surface,v.tiles])pic.addEventListener('contextrestored',invalidate);
   v.c=v.surface.getContext('2d',{alpha:false});v.pen=v.tiles.getContext('2d');
  }
  const {surface,tiles,c,pen}=v;
  if(!c||!pen||c.isContextLost?.()||pen.isContextLost?.())return null;
  const stamp=[revision,i,h].join('/');
  if(v.stamp!==stamp){
   const topPad=Math.ceil(high*.42);
   let top=high+topPad+4;
   v.planes=keys.map(([name,start,speed])=>{
    const height=Math.ceil(high*(1402-start)/1402);
    const plane={name,top,height,speed};top+=height+4;return plane;
   });
   if(tiles.height!==top||tiles.width!==wide){
    tiles.width=surface.width=wide;tiles.height=top;surface.height=high;
   }
   pen.clearRect(0,0,wide,top);
   const colors=[['#74c9ef','#a4e2e6','#c3f0f1'],['#524994','#7673ba','#ec899d','#ffba84','#ffe3a4'],['#040a24','#091638','#243b73','#505e99','#9c87ad']][i];
   const grad=pen.createLinearGradient(0,0,0,high+topPad);
   grad.addColorStop(0,colors[0]);
   colors.slice(1).forEach((v,n)=>grad.addColorStop((topPad+high*(i?[0,.34,.58,.8]:[0,1])[n])/(high+topPad),v));
   pen.fillStyle=grad;pen.fillRect(0,0,wide,high+topPad);
   for(const {name,top,height} of v.planes){
    const im=images[name+layers[i]]||images[name]||images[name+'-sunset']||images[name+'-moon'];
    if(im)pen.drawImage(im,0,top,wide,height);
    else if(name==='sakura'){pen.fillStyle=['#acd383','#e0b469','#477e79'][i];pen.fillRect(0,top+height*.76,wide,height*.24)}
   }
   v.stamp=stamp;v.pos=-1;v.pad=topPad;
  }
  const pos=Math.round(d*2);
  if(v.pos!==pos){
   c.drawImage(tiles,0,Math.max(0,v.pad-Math.round(pos*.33)),wide,high,0,0,wide,high);
   for(const {top,height,speed} of v.planes){
    const y=high-height+Math.round(pos*speed);
    if(y<high)c.drawImage(tiles,0,top,wide,height,0,y,wide,height);
   }
   v.pos=pos;
  }
  return surface;
 }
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
   // Continuous wind: keep the original opening positions, wrap only
   // beyond both screen edges. Horizontal motion never resets on a pan.
   const seed=i*2.39,initial=xs[i%xs.length]+(39+i%4*6)*Math.sin(seed)+8*Math.sin(seed*1.7+i);
   const speed=1.75+(w-64)*.033+(i%4)*.29;
   const travel=skyTime*speed+4*(Math.sin(skyTime*.115+seed)-Math.sin(seed));
   const pad=w+12,span=W+pad+12;
   const x=((initial+travel+pad)%span+span)%span-pad;
   ctx.globalAlpha=(1-dark*.71-dusk*.26)*(.68+.065*(i%4))*(.55+.45*smooth((y+h-15)/80))*smooth((peak-y-h+18)/48);
   ctx.drawImage(sheet,id%2*256+2,Math.floor(id/2)*144+4,252,sh,x,y-extra,w,h);
  }
  ctx.restore();
 }
 return function paint(){
  const h=H+extra,d=Math.max(0,-camera);
  if(sceneId())release();
  else{
   const i=dark>0?2:dusk>0?1:0,alpha=dark||dusk,from=alpha===1?i:Math.max(0,i-1);
   const a=view(from,d,h),b=from!==i?view(i,d,h):null;
   if(a)ctx.drawImage(a,0,-extra,W,h);
   else{ctx.fillStyle=['#abdae3','#eeaa87','#253562'][from];ctx.fillRect(0,-extra,W,h)}
   if(b){ctx.globalAlpha=alpha;ctx.drawImage(b,0,-extra,W,h);ctx.globalAlpha=1}
   if(dark>.01){ctx.save();ctx.translate(0,-extra);stars(d,h);ctx.restore()}
   // Warm the next exposure outside the transition itself, without touching play time.
   const u=skyTime%330;
   const next=u>86&&u<=90?1:u>131&&u<=135?2:u>251&&u<=255?1:u>296&&u<=300?0:-1;
   if(next>=0&&views[next%2].stamp!==[revision,next,h].join('/')&&!warming){
    warming=true;
    const warm=()=>{warming=false;if(playing&&free&&H+extra===h&&Math.abs(skyTime%330-u)<4)view(next,d,h)};
    if(window.requestIdleCallback)requestIdleCallback(warm,{timeout:600});else setTimeout(warm,100);
   }
  }
  paintClouds(d,h);
 };
})();

// Leaf and petal births thin out as the ground passes out of view.
// Keep the last cohort moving rather than teleporting it back to the top.
const foliage=[[],[]];
function leafOpacity(i,d,h,k){
 const p=foliage[k][i]??={cycle:-1,active:true},speed=k?12+i%7*3:10+i%4*4;
 const cycle=Math.floor(((k?i*133:i*73)+skyTime*speed)/(h+(k?28:20)));
 // Kyoto meadow ends 148 units above the lower edge and moves with the platform.
 const limit=k===1?148:Math.max(76,h*.14),fade=1-ease((d-limit)/(k===1?52:95));
 if(p.cycle!==cycle||d<=limit){p.cycle=cycle;p.active=fade>((i*7+3)%16)/16}
 return p.active?fade:0;
}
function backdrop(){
 season();aircraft();scenery();
 if(sceneId()){if(sceneId()===4&&(finale||-camera>=435))fujiLight(true);landscape();return;}
 fujiLight();
 const t=skyTime,d=-camera,h=H+extra;
 for(let i=0;i<12;i++){
  const opacity=leafOpacity(i,d,h,0);if(!opacity)continue;
  const y=(i*73+t*(10+i%4*4))%(h+20)-10-extra;
  ctx.save();ctx.globalAlpha=opacity*(1-.28*dark);
  ctx.translate((i*131+Math.sin(i+t*.45)*22+20)%440,y);
  ctx.rotate(i+t*.65);ellipse(ctx,0,0,3.9,2.2,'#ffb6acb0');ctx.restore();
 }
}
// Soil and grass are registered to the feet, not the drifting background.
function groundFoot(x,y){
 const k=sceneId(),right=x>210;
 ctx.save();ctx.translate(x,y);if(right)ctx.scale(-1,1);
 ellipse(ctx,1,.3,15,3,k===2?'#8398ba51':'#60514139');
 ellipse(ctx,0,0,8,1.9,'#51443933');
 if(k===2){
  for(const [u,v,w,h] of [[-4,-1,7,3.2],[4,0,5,2.4],[-11,.8,3,1.8]]){
   ellipse(ctx,u,v+.8,w,h,'#b9d3ef');ellipse(ctx,u,v,w,h,'#f6fcff');
  }
 }else{
  ellipse(ctx,0,.1,7.6,1.7,k===4?'#819483':'#afa36d');
  for(const [u,v,s] of [[5,0,2.7],[8,1,1.6],[-8,1,2],[-2,1,1.6]]){
   ellipse(ctx,u,v,s,s*.7,k===4?'#7b8689':'#978c74');
   ellipse(ctx,u-.2,v-.5,s*.9,s*.51,k===4?'#b3c0bf':'#d6c8a1');
  }
  for(let j=0;j<9;j++){
   const a=j*1.6+(right?1:0),u=j<6?-5:4,h=2.7+3.3*Math.abs(Math.cos(a));
   ctx.beginPath();ctx.moveTo(u-1,.2);ctx.quadraticCurveTo(u-1,-h*.7,u+Math.sin(a)*5,-h);ctx.lineTo(u+1,0);
   ctx.fillStyle=(k===4?['#729585','#aec48c','#89ae8e']:k===1?['#ab9e46','#c9b854','#8a9c56']:['#7d9f53','#afc662','#95b455'])[j%3];ctx.fill();
  }
  if(k===1){ctx.rotate(-.3);ellipse(ctx,1,.4,3,1.5,'#e2843b');ellipse(ctx,-10,-2,2.5,1.2,'#f0ba48');}
 }
 ctx.restore();
}
function draw(){
 const realCamera=camera,realAim=pointY();
 camera=browsing()?browseY:lens();try{
 ctx.setTransform(canvas.width/W,0,0,canvas.height/(H+extra),0,extra*2);backdrop();
 ctx.save();ctx.translate(0,-camera);
 if(!browsing()&&inspectY===null&&phase==='aim'&&!powerMode&&!goalCount){const y=realAim;ctx.save();ctx.setLineDash([4,6]);ctx.strokeStyle=dark>.5?'#ebecffa0':'#446c65a0';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(aim,y+18);ctx.lineTo(aim,Math.max(y+18,camera+H+2));ctx.stroke();ctx.restore();}
 const ribbon=FLOOR-goalHeight;
 if(!free&&!finale&&ribbon>=camera-extra&&ribbon<=camera+H){ctx.save();ctx.globalAlpha=clamp((ribbon-camera+extra-55)/22,0,1);ctx.strokeStyle=goalCount?'#e0568b':'#c95077';ctx.lineWidth=goalCount?4+2*Math.sin(goalHold*Math.PI*2)**2:3;ctx.setLineDash([9,5]);ctx.beginPath();ctx.moveTo(0,ribbon);ctx.lineTo(W,ribbon);ctx.stroke();ctx.setLineDash([]);for(let i=10;i<W;i+=28){fillShape(ctx,[[i,ribbon],[i+14,ribbon],[i+7,ribbon+10]],i%3?'#e9a0b0':'#edbc61','#c95077',.4);}
 if(challengeKind==='bonus'){
  rect(ctx,18,ribbon-13,59,25,12,'#fff6dc','#da6681',1.4);
  ctx.fillStyle='#cd426b';ctx.textAlign='center';ctx.font='bold 16px sans-serif';ctx.fillText('♥ +1',47,ribbon+5);
 }
 ctx.restore();}
 let w=params.platform;
 // platform supports
 // The rim catches light from the same upper-left source as the wood.
 if(free){
  ctx.fillStyle='#828f7d';ctx.fillRect(210-w/2+15,FLOOR+22,11,24);ctx.fillRect(210+w/2-26,FLOOR+22,11,24);
 }else for(const x of [210-w/2+15,210+w/2-26]){
  const y=FLOOR+22;
  const steel=ctx.createLinearGradient(x,0,x+11,0);
  ['#959d95','#f7f0db','#cbd0c5','#a5afab','#869392'].forEach((col,i)=>steel.addColorStop([0,.16,.32,.66,1][i],col));
  rect(ctx,x+.5,y+.5,10,23,1,steel,'#768486',1);
  ctx.fillStyle='#46353125';ctx.fillRect(x+1,y+1,9,3);
 }
 for(const x of [210-w/2+20.5,210+w/2-20.5])groundFoot(x,grassLine);
 for(let rail of ramps){
  const v=rail.verts.map(p=>[p.x,p.y]);fillShape(ctx,v,'#dfa568','#ae7349',.85);
  const top=v.filter(p=>p[1]===Math.min(...v.map(o=>o[1]))||p[1]===FLOOR);
  if(top.length>=2)line(ctx,[top[0],top[1]],'#ffdb8c',3);
 }
 if(ramps.length){
  guardBracket(ctx,210-w/2,1);
  guardBracket(ctx,210+w/2,-1);
 }
 timber(ctx);
 timberEnds(ctx,w);
 drawPebbles();
 if(!browsing()&&inspectY===null&&phase==='aim'&&!powerMode&&!goalCount){
  const y=realAim;
  art(ctx,activePiece(),aim,y,angle,true);expression(activePiece(),aim,y+1.65*Math.sin(performance.now()*.0038),angle,null);
  const hintPiece=activePiece();let marker=hintPiece.kind==='milk'?y-8:y;
  if(hintPiece.stage!==undefined){const top=Math.min(...(compound[hintPiece.kind]||[[hintPiece,0,0]]).flatMap(([part,x,z])=>part.poly.map(([u,v])=>(u+x)*Math.sin(angle)+(v+z)*Math.cos(angle))));marker=y+Math.min(0,top+31);}
  ctx.fillStyle=dark>.5?'#fff5dc':'#42685e';ctx.beginPath();ctx.moveTo(aim-5,marker-44);ctx.lineTo(aim+5,marker-44);ctx.lineTo(aim,marker-37);ctx.closePath();ctx.fill();
 }
 const paintTime=performance.now();prepareGelFrame(paintTime);
 for(let b of bodies.slice(1)){
  const assembly=b.type.assemblyArt;
  if(assembly&&!b.type.assemblyLead)continue;
  const pad=assembly?Math.max(assembly.artBounds[2],assembly.artBounds[3]):0;
  if(b.maxY<camera-extra-40-pad||b.minY>camera+H+40+pad)continue;
  const started=landingFx.get(b._nid),elapsed=started===undefined?1:(performance.now()-started)/190;
  if(elapsed>=1&&started!==undefined)landingFx.delete(b._nid);
  // Preserve the approved silhouette. Impact only changes the eyelids.
  const offset=pressedArt.get(b.structureId||b);
  if(offset){ctx.save();ctx.translate(offset.x,offset.y)}
  if(b.type.kind==='gel')drawSticky(b,paintTime);
  else{const pose=b.structureId?boardPose(b):b;art(ctx,b.type,pose.x,pose.y,pose.angle);}
  expression(b.type,b.x,b.y,b.angle,b);
  if(offset)ctx.restore();
  const eligible=powerMode==='ice'&&!!iceSupport(b);
  if(powerMode&&!directPaw){
   ctx.save();selectionPath(ctx,b);
   if(powerMode==='blast'||powerMode==='paw'||eligible){
    const chosen=sameToy(b,hoverBody)||sameToy(b,pawTarget);ctx.strokeStyle=powerMode==='blast'?(chosen?'#c14f25':'#f6a85f'):powerMode==='paw'?(chosen?'#4a7837':'#93ba63'):(chosen?'#298cb4':'#76cee9');
    ctx.lineWidth=chosen?4:2;ctx.setLineDash(chosen?[]:[4,4]);ctx.stroke();
   }
   ctx.restore();
  }
 }
 // Render the same crystal skin in both modes; only actual ice-bond members.
 const crystals=new Map();
 for(const pair of bonds)for(const b of pair){if(!bodies.includes(b))continue;const root=rootOf(b);if(!crystals.has(root))crystals.set(root,new Set());for(const part of woodParts(b))crystals.get(root).add(part);}
 for(const members of crystals.values())drawCrystal([...members]);
 if(powerMode==='paw'&&pawTarget){
  ctx.save();selectionPath(ctx,pawTarget);
  if(directPaw){
   // A soft, render-only selection halo; only the held piece is outlined.
   ctx.lineJoin='round';ctx.strokeStyle='rgba(255,249,214,.42)';ctx.lineWidth=7;ctx.shadowColor='rgba(255,249,214,.85)';ctx.shadowBlur=9;ctx.stroke();
   ctx.shadowBlur=0;ctx.strokeStyle='rgba(255,255,237,.96)';ctx.lineWidth=2.1;ctx.stroke();
  }else{ctx.strokeStyle='#4a7837';ctx.lineWidth=3;ctx.stroke();}
  ctx.restore();
 }
 for(let e of effects){
  if(e.kind==='poof'){drawPuff(e);continue;}
  let t=e.t;ctx.save();ctx.globalAlpha=Math.max(0,1-t/.65);ctx.strokeStyle=e.kind==='ice'?'#78d5f6':e.kind==='paw'?'#84ad57':e.kind==='guard'?'#f6d174':'#f2a249';ctx.lineWidth=4*(1-t/.65)+1;ctx.beginPath();ctx.arc(e.x,e.y,12+t*117,0,Math.PI*2);ctx.stroke();
  for(let p of e.particles)ellipse(ctx,e.x+p.vx*t,e.y+p.vy*t+70*t*t,p.r,p.r,'#c95d37');
  if(e.kind==='paw'){ctx.fillStyle='#526d36';ctx.font='bold 26px sans-serif';ctx.textAlign='center';ctx.fillText(e.dir<0?'◀':'▶',e.x+e.dir*(10+t*30),e.y-10);}
  if(e.kind==='ice'){ctx.fillStyle='#dff8ff';ctx.font='bold 26px sans-serif';ctx.textAlign='center';ctx.fillText('❄',e.x,e.y-8);}
  ctx.restore();
 }

 if(debugCollision){
  ctx.save();ctx.lineJoin='round';ctx.lineWidth=1.25;
  for(const b of [...bodies,...logRelief,...ramps]){
   path(ctx,b.verts.map(v=>[v.x,v.y]));ctx.strokeStyle=b.static?'#673ab7':lastSupport.has(b)?'#0079be':'#dc4141';ctx.stroke();
  }
  if(phase==='aim'&&!powerMode&&!goalCount){
   ctx.save();ctx.translate(aim,pointY());ctx.rotate(angle);ctx.strokeStyle='#009276';ctx.setLineDash([3,2]);
   const p=activePiece();for(const [part,x,y] of compound[p.kind]||[[p,0,0]]){path(ctx,part.poly.map(v=>[v[0]+x,v[1]+y]));ctx.stroke();}ctx.restore();
  }
  ctx.restore();
 }
 face();ctx.restore();visit();
 if(inspectY!==null&&phase==='aim'&&!powerMode&&!goalCount&&!browsing()){
  // Compact preview doubles as a return target and never moves the real piece.
  ctx.save();ctx.translate(210,34-extra);ctx.globalAlpha=returning ? .8 : .96;
  rect(ctx,-36,-24,72,50,20,'#fff8e6eb','#ae8b6680',1);
  const piece=activePiece(),radius=Math.max(...(compound[piece.kind]||[[piece,0,0]]).flatMap(([part,x,y])=>part.poly.map(([u,v])=>Math.hypot(u+x,v+y))));
  art(ctx,piece,0,3,angle,false,Math.min(.85,18/radius));
  line(ctx,[[-5,-15],[0,-19],[5,-15]],'#806953',2);ctx.restore();
 }
 if(debugCollision){ctx.save();ctx.font='bold 10px sans-serif';ctx.fillStyle='#f9fcf4ee';ctx.fillRect(5,45-extra,190,16);ctx.fillStyle='#214750';ctx.fillText('輪廓檢查：藍＝接觸連通　紅＝未連通',8,56-extra);ctx.restore();}
 }finally{camera=realCamera;}
}
// Render-only skin: offset each convex collision polygon a little, then draw
// their UNION, not a convex hull around the group. Concavities stay open.
// No new bodies, collision polygons, masses, impulses or physics parameters.
const ICE_RIM=1.8,ICE_CORNER_CAP=2.8;
const cross2=(ax,ay,bx,by)=>ax*by-ay*bx;
function crystalPolygon(body){
 let v=body.verts.map(p=>[p.x,p.y]);
 const area=v.reduce((sum,p,i)=>{const q=v[(i+1)%v.length];return sum+cross2(...p,...q);},0);
 if(area<0)v.reverse(); // All paths same winding for a nonzero-fill union.
 const normal=(p,q)=>{const dx=q[0]-p[0],dy=q[1]-p[1],d=Math.hypot(dx,dy)||1;return [dy/d,-dx/d];};
 const outer=[];
 for(let i=0;i<v.length;i++){
  const p=v[i],u=normal(v[(i+v.length-1)%v.length],p),w=normal(p,v[(i+1)%v.length]);
  const k=ICE_RIM/Math.max(1e-6,1+u[0]*w[0]+u[1]*w[1]),dx=(u[0]+w[0])*k,dy=(u[1]+w[1])*k;
  if(Math.hypot(dx,dy)<=ICE_CORNER_CAP)outer.push([p[0]+dx,p[1]+dy]);
  else outer.push([p[0]+u[0]*ICE_RIM,p[1]+u[1]*ICE_RIM],[p[0]+w[0]*ICE_RIM,p[1]+w[1]*ICE_RIM]);
 }
 return outer;
}
// Clip a segment against a convex polygon; the covered interval is hidden
// from the outer border. Coincident same-facing edges keep one copy.
function coveredInterval(a,b,poly,keepCoincident){
 let lo=0,hi=1;const dx=b[0]-a[0],dy=b[1]-a[1];
 for(let i=0;i<poly.length;i++){
  const p=poly[i],q=poly[(i+1)%poly.length],ex=q[0]-p[0],ey=q[1]-p[1];
  const c=cross2(ex,ey,a[0]-p[0],a[1]-p[1]),d=cross2(ex,ey,dx,dy);
  if(Math.abs(d)<1e-8){if(c< -1e-7)return null;if(Math.abs(c)<1e-7&&keepCoincident&&ex*dx+ey*dy>0)return null;continue;}
  const t=-c/d;if(d>0)lo=Math.max(lo,t);else hi=Math.min(hi,t);
  if(hi-lo<=1e-7)return null;
 }
 return [lo,hi];
}
function crystalEdges(polys){
 const edges=[];
 for(let i=0;i<polys.length;i++)for(let j=0;j<polys[i].length;j++){
  const a=polys[i][j],b=polys[i][(j+1)%polys[i].length];let open=[[0,1]];
  for(let k=0;k<polys.length&&open.length;k++)if(k!==i){
   const cut=coveredInterval(a,b,polys[k],i<k);if(!cut)continue;
   const [l,h]=cut;open=open.flatMap(([s,e])=>h<=s||l>=e?[[s,e]]:[...(l>s?[[s,l]]:[]),...(h<e?[[h,e]]:[])]);
  }
  const at=t=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
  for(const [s,e] of open)if(e-s>1e-6)edges.push([at(s),at(e)]);
 }
 return edges;
}
// No seam lines are shown when selecting one composite souvenir.
function selectionPath(c,b){
 if(!b.type?.assemblyArt){path(c,b.verts.map(v=>[v.x,v.y]));return;}
 const polygons=woodParts(b).map(o=>o.verts.map(v=>[v.x,v.y]));
 c.beginPath();for(const [a,z] of crystalEdges(polygons)){c.moveTo(...a);c.lineTo(...z);}
}
function drawCrystal(members){
 const polys=members.map(crystalPolygon),points=polys.flat();if(!points.length)return;
 const minX=Math.min(...points.map(v=>v[0])),maxX=Math.max(...points.map(v=>v[0])),minY=Math.min(...points.map(v=>v[1])),maxY=Math.max(...points.map(v=>v[1]));
 ctx.save();ctx.lineJoin='round';ctx.beginPath();
 for(const poly of polys){poly.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();}
 const g=ctx.createLinearGradient(minX,minY,maxX,maxY);g.addColorStop(0,'#e6fbff77');g.addColorStop(.48,'#b4e4f331');g.addColorStop(1,'#50b2d766');ctx.fillStyle=g;ctx.fill();ctx.clip();
 const tones=['#e8fdff91','#81c9e166','#f3ffff75','#58a6c75e'];
 for(let n=0;n<polys.length;n++){
  const outer=polys[n],cx=members[n].x,cy=members[n].y,inner=outer.map(([x,y])=>[x+(cx-x)*.17,y+(cy-y)*.17]);
  for(let i=0;i<outer.length;i++){const j=(i+1)%outer.length;path(ctx,[outer[i],outer[j],inner[j],inner[i]]);ctx.fillStyle=tones[i%tones.length];ctx.fill();line(ctx,[outer[i],inner[i],inner[j]],'#eaffffb3',1.05);}
  const q=[cx,cy];for(let i=0;i<inner.length;i+=3){const j=(i+2)%inner.length;path(ctx,[inner[i],q,inner[j]]);ctx.fillStyle=i%2?'#b3e9ff1a':'#ffffff28';ctx.fill();line(ctx,[inner[i],q,inner[j]],'#e7faff65',.8);}
 }
 ctx.restore();ctx.save();ctx.lineJoin='round';ctx.lineCap='round';ctx.beginPath();
 for(const [a,b] of crystalEdges(polys)){ctx.moveTo(...a);ctx.lineTo(...b);}
 ctx.strokeStyle='#287c9bd9';ctx.lineWidth=3;ctx.stroke();ctx.strokeStyle='#e8fbffe6';ctx.lineWidth=1.15;ctx.stroke();ctx.restore();
}
function animate(ts){
 if(!playing||(!netMode&&!$('sheet').hidden&&$('choice').hidden)||document.hidden){lastTs=0;timeClockAt=0;frame=requestAnimationFrame(animate);return}
 if(netMode&&!netHost()){
  const delta=lastTs?Math.min(.065,(ts-lastTs)/1000):0;lastTs=ts;skyTime+=delta;bridge()?.render(ts);browseFrame(delta);showClock();draw();placePawControls();frame=requestAnimationFrame(animate);return;
 }
 if(netMode&&!bridge()?.available()){browseFrame(lastTs?Math.min(.065,(ts-lastTs)/1000):0);lastTs=ts;timeClockAt=0;clockRunning=false;clockWaiting=false;showClock();draw();frame=requestAnimationFrame(animate);return;}


 const delta=lastTs?Math.min(.065,(ts-lastTs)/1000):0;lastTs=ts;
 if(free&&browsing()){skyTime+=Math.min(delta,1/30);browseFrame(delta);draw();frame=requestAnimationFrame(animate);return;}
 for(let e of effects)e.t+=delta;effects=effects.filter(e=>e.t<.65);hintTime=Math.max(0,hintTime-delta);
 // The same time base applies across rolling, detachment and free fall.
 // Clock and camera stay on display time.
 timeScale=params.motionRate;
 acc+=delta*timeScale;while(acc>=1/120){tick(1/120);acc-=1/120;}
 const visualDt=Math.min(delta,1/30);advanceCamera(visualDt);skyTime+=visualDt;browseFrame(delta);advanceClock(ts);
 if(powerMode)message(powerMessage(),powerMode==='ice'?'ice':powerMode==='paw'?'paw':'target');
 draw();placePawControls();if(netMode)bridge()?.frame(ts);frame=requestAnimationFrame(animate);
}
$('reviewGame').onclick=startReview;$('reviewExit').onclick=leaveBrowse;$('bonusGame').onclick=startBonus;$('quitBonus').onclick=advanceStage;$('skipTurn').onclick=skipTurn;
$('rewardDismiss').addEventListener('click',()=>{rewardMenuOpen=false;updatePowers();});
$('guard').addEventListener('click',useGuard);for(let k of Object.keys(rewardMeta))$('reward-'+k).addEventListener('click',()=>chooseReward(k));
$('ice').addEventListener('click',useIce);$('blast').addEventListener('click',useBlast);$('paw').addEventListener('click',usePaw);$('again').addEventListener('click',restart);$('drop').addEventListener('click',drop);
// A precise tap, followed by gradual acceleration only after holding.
let stopHold=()=>{};
function bindHold(id,first,repeat,interval=16,onRelease=null){
 const el=$(id);let delay=null,timer=null,held=false,repeated=false,start=0,last=0;
 function stop(){el.classList.remove('key-down');if(held&&repeated&&onRelease)onRelease();held=false;repeated=false;clearTimeout(delay);clearInterval(timer);delay=timer=null;}
 el.addEventListener('pointerdown',e=>{
  if(el.disabled||e.button!==0||held)return;e.preventDefault();stopHold();stopHold=stop;held=true;el.classList.add('key-down');try{el.setPointerCapture(e.pointerId)}catch{}first();
  delay=setTimeout(()=>{if(held){start=last=performance.now();timer=setInterval(()=>{
   if(el.disabled||!held){stop();return;}const now=performance.now(),dt=Math.min((now-last)/1000,.06);last=now;repeated=true;repeat((now-start)/1000,dt);
  },interval);}},230);
 });
 for(let event of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(event,stop);
 el.addEventListener('click',e=>{if(e.detail===0&&!el.disabled)first();});
}
const moveSpeed=t=>Math.min(135,30+t*92),rotateSpeed=t=>Math.min(155,25+t*112);
bindHold('left',()=>aimX(aim-1),(t,dt)=>aimX(aim-moveSpeed(t)*dt));
bindHold('right',()=>aimX(aim+1),(t,dt)=>aimX(aim+moveSpeed(t)*dt));
bindHold('ccw',()=>rotate(-1),(t,dt)=>rotate(-rotateSpeed(t)*dt,true),16,snapAngle);
bindHold('cw',()=>rotate(1),(t,dt)=>rotate(rotateSpeed(t)*dt,true),16,snapAngle);
const pawHoldSpeed=t=>Math.min(102,24+t*80);
bindHold('pawLeft',()=>pushPaw(-1),(t)=>pushPaw(-1,pawHoldSpeed(t),true),48);
bindHold('pawRight',()=>pushPaw(1),(t)=>pushPaw(1,pawHoldSpeed(t),true),48);
const releaseDropKey=()=>$('drop').classList.remove('key-down');
$('drop').addEventListener('pointerdown',e=>{if(!$('drop').disabled&&e.button===0)$('drop').classList.add('key-down');});
for(const name of ['pointerup','pointercancel','lostpointercapture','pointerleave'])$('drop').addEventListener(name,releaseDropKey);
window.addEventListener('blur',()=>{stopHold();releaseDropKey();});document.addEventListener('visibilitychange',()=>{if(document.hidden){stopHold();releaseDropKey();}});
for(let b of document.querySelectorAll('[data-n]'))b.addEventListener('click',()=>{if(players!==+b.dataset.n){players=+b.dataset.n;restart();}});
$('continueGame').addEventListener('click',advanceStage);
function pointer(e){const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*W/r.width,y:(e.clientY-r.top)*(H+extra)/r.height-extra};}
function locate(e){aimX(pointer(e).x);}
// Shared aim and stack gesture routing for both game modes.
// A rotation session belongs to the first finger until it lifts.
const touches=new Map();let gesture=null,gestureTimer=null,gestureRepeat=null,lastAimTap=null;
const TAP_SLOP=12, DOUBLE_TAP_MS=330, DOUBLE_TAP_RADIUS=24, HIT_SLOP=9;
const DIRECT_PAW_MS=155, BUTTON_PAW_MS=350;
// Stack taps use a separate sequence: two points choose direction; a third
// tap on the original body takes priority over freezing.
const STACK_TAP_MS=330, DIRECTION_MIN=8, DIRECTION_COS=.5;
let stackTaps=[],stackTapTimer=null;
function clearStackTaps(){clearTimeout(stackTapTimer);stackTapTimer=null;stackTaps=[];}
function armStackTaps(){clearTimeout(stackTapTimer);stackTapTimer=setTimeout(commitStackTaps,STACK_TAP_MS);}
function commitStackTaps(){
 const seq=stackTaps;clearStackTaps();if(!validGesture()||!seq.length)return;
 const a=seq[0].body;if(!a||!bodies.includes(a))return;
 if(seq.length===1){
  if(powerMode==='paw'){if(sameToy(pawTarget,a)){cancelPower();message('已完成微調');}else selectPaw(a);}
  return;
 }
 if(powerMode==='ice'||powerMode==='blast')return;
 const target=directionalIce(a,seq[0],seq[1]);
 if(target){if(ensurePower('ice'))weld(a,target);}
 else message('請朝相互接觸的物件點第二下','ice');
}
function directionalIce(a,first,second){
 // World coordinates account for camera motion; relative direction is from
 // first tap to second tap, not a fixed downward direction.
 const dx=second.wx-first.wx,dy=second.wy-first.wy,d=Math.hypot(dx,dy);
 if(d<DIRECTION_MIN)return null;
 const candidates=[];
 for(const b of bodies.slice(1)){
  if(!canPair(a,b))continue;
  const compoundTap=a.structureId||b.structureId;
  const bx=b.x-(compoundTap?first.wx:a.x),by=b.y-(compoundTap?first.wy:a.y),dist=Math.hypot(bx,by);
  if(compoundTap&&woodParts(b).some(p=>polyDistance(second.wx,second.wy,p.verts)===0)){candidates.push({b,dist,hit:0});continue;}
  if(!dist||(bx*dx+by*dy)/(dist*d)<DIRECTION_COS)continue;
  candidates.push({b,dist,hit:polyDistance(second.wx,second.wy,b.verts)});
 }
 candidates.sort((u,v)=>u.hit-v.hit||u.dist-v.dist);
 return candidates[0]?.b||null;
}
function recordStackTap(t){
 const now=performance.now(),prev=stackTaps.at(-1);
 if(prev&&t.started-prev.time>STACK_TAP_MS)commitStackTaps();
 if(!stackTaps.length){if(!t.body||!bodies.includes(t.body))return;stackTaps=[{...t,time:now}];armStackTaps();return;}
 const first=stackTaps[0];
 if(stackTaps.length===2){
  const second=stackTaps[1];
  if(sameToy(t.body,first.body)&&sameToy(second.body,first.body)&&bodies.includes(first.body)){
   clearStackTaps();if(ensurePower('blast'))detonate(first.body);return;
  }
  // A third tap on a different body is not a blast. Cancel the ambiguous
  // sequence instead of firing a surprising freeze while a third tap occurs.
  clearStackTaps();return;
 }
 stackTaps.push({...t,time:now});armStackTaps();
}
function stopGestureTimers(){clearTimeout(gestureTimer);clearInterval(gestureRepeat);gestureTimer=gestureRepeat=null;}
function releaseDirectPaw(){
 if(!directPaw)return;
 stopGestureTimers();cancelPower();
 if(!terminal())message(phase==='aim'?'已完成微調':'等待整座塔穩定…');
}
function clearGesture(){browseDrag=null;stopGestureTimers();clearStackTaps();touches.clear();gesture=null;dragging=false;lastAimTap=null;releaseDirectPaw();}
function validGesture(){return !lossPending&&playing&&$('sheet').hidden&&!terminal()&&netAct();}
function polyDistance(x,y,poly){
 let pos=false,neg=false,d=Infinity;
 for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length],dx=b.x-a.x,dy=b.y-a.y,c=dx*(y-a.y)-dy*(x-a.x);pos||=c>1e-7;neg||=c< -1e-7;
  const t=clamp(((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy||1),0,1);d=Math.min(d,Math.hypot(x-a.x-dx*t,y-a.y-dy*t));}
 return pos&&neg?d:0;
}
function aimHit(p){
 if(phase!=='aim'||powerMode||goalCount||inspectY!==null)return false;
 const type=activePiece(),c=Math.cos(angle),sn=Math.sin(angle),dy=p.y+camera-pointY(),dx=p.x-aim;
 const x=dx*c+dy*sn,y=-dx*sn+dy*c;
 const parts=compound[type.kind]||[[type,0,0]];
 // Art extends a few units beyond the collision polygon (ears, handles, bob).
 return parts.some(([part,ox,oy])=>polyDistance(x-ox,y-oy,part.poly.map(([x,y])=>({x,y})))<=5);
}
function touchPoint(e){const p=pointer(e),body=atBody(p.x,p.y),slop=HIT_SLOP*W/canvas.getBoundingClientRect().width;
 let nearBody=body,best=slop;const worldY=p.y+lens();
 if(!body)for(const b of bodies.slice(1)){const d=polyDistance(p.x,worldY,b.verts);if(d<=best){nearBody=b;best=d;}}
 return {x:e.clientX,y:e.clientY,endX:e.clientX,endY:e.clientY,wx:p.x,wy:worldY,body,nearBody,aimHit:!body&&aimHit(p),offset:aim-p.x,aimPiece:activePiece(),aimReward:placingReward};
}
function activatePaw(g,t){
 if(!validGesture()||gesture!==g||g.points.length!==1||g.moved||!bodies.includes(t.body)||powerMode!==g.mode||powerMode&&powerMode!=='paw')return;
 g.held=true;lastAimTap=null;clearStackTaps();
 if(powerMode!=='paw')choosePower('paw',true);
 if(pawTarget!==t.body)selectPaw(t.body);
 // Drive time begins at the first intentional offset, never during a stationary hold.
 // Keep the original card controls separate from the direct fingertip response.
 const start=performance.now();
 let lastX=t.x,lastMove=start,velocity=0,origin=t.x,furthest=t.x,sign=0;
 if(!g.mode)g.nudge=()=>{
  if(!validGesture()||gesture!==g||powerMode!=='paw'||pawTarget!==t.body||!bodies.includes(t.body)){stopGestureTimers();releaseDirectPaw();return;}
  const now=performance.now();
  if(g.touch&&t.endX!==lastX){
   const step=t.endX-lastX,dt=clamp(now-lastMove,8,88),v=step*1000/dt;
   if(sign&&(furthest-t.endX)*sign>4){origin=furthest;velocity=0;sign=0;}
   if(!sign||step*sign>0){sign=Math.sign(step);furthest=t.endX;}
   velocity=velocity*.45+.55*v;lastX=t.endX;lastMove=now;
  }
  const dx=t.endX-origin,range=Math.abs(dx);
  if(range<=(g.touch?(g.direction?2:3):(g.direction?4:6))){
   g.direction=0;return;
  }
  const dir=Math.sign(dx);
  if(dir!==g.direction){g.direction=dir;g.driveStart=now;g.lastImpulse=-Infinity;}
  if(now-g.lastImpulse<(g.touch?24:43))return;
  const travel=clamp((range-7)/41,0,1),elapsed=(now-g.driveStart)/1000;
  const speed=20+4*travel+(8+44*travel)*ease(elapsed/1.7);
  const boost=g.touch?ease((dir*velocity-26)/160)*(1-ease((now-lastMove-18)/95)):0;
  const force=g.touch?clamp(16+travel*16+(7+25*travel)*ease(elapsed/1.6)+boost*66,16,100):speed;
  pushPaw(dir,force,true);g.lastImpulse=now;
 };
 gestureRepeat=setInterval(()=>{
  if(g.nudge){g.nudge();return;}
  if(!validGesture()||gesture!==g||powerMode!=='paw'||pawTarget!==t.body||!bodies.includes(t.body)){stopGestureTimers();releaseDirectPaw();return;}
  const dx=t.endX-t.x;if(Math.abs(dx)>8)pushPaw(Math.sign(dx),pawHoldSpeed((performance.now()-start)/1000),true);
 },g.touch&&!g.mode?30:48);
 if(g.nudge)g.nudge();
}
function rotationBearing(a,b){
 const r=canvas.getBoundingClientRect();
 return Math.atan2((b.endY-a.endY)*(H+extra)/r.height,(b.endX-a.endX)*W/r.width);
}
function rotatePractice(g){
 if(!g.rotating||g.released||touches.size!==2||!validGesture()||phase!=='aim'||powerMode||goalCount)return;
 const [a,b]=g.points;
 if(Math.hypot(b.endX-a.endX,b.endY-a.endY)<12){g.bearing=null;return;}
 const bearing=rotationBearing(a,b);
 if(g.bearing!==null){const delta=Math.atan2(Math.sin(bearing-g.bearing),Math.cos(bearing-g.bearing));angle+=delta;updateAngle();if(netRemote())emitCommand('aim',{x:aim,a:angle});}
 g.bearing=bearing;
}
function startPractice(e,id){
 if(browsing()){leaveBrowse();return;}
 if(returning)return;
 if(!gesture&&inspectY!==null&&phase==='aim'&&!powerMode&&!goalCount){
  const pt=pointer(e);
  if(Math.abs(pt.x-210)<37&&Math.abs(pt.y+extra-34)<26){clearGesture();returnTop();return;}
 }
 const watching=!lossPending&&netMode&&!netAct()&&playing&&$('sheet').hidden&&!terminal()&&bridge()?.available();
 if((!validGesture()&&!watching)||touches.has(id)||(watching&&touches.size))return;
 const t=touchPoint(e);t.started=performance.now();
 if(!watching&&!gesture&&!stackTaps.length&&visitorHit&&((visitorHit.eagle&&t.wy-lens()<visitorHit.y+20)||(!powerMode&&!visitorHit.eagle&&!t.body&&!t.aimHit))&&Math.abs(t.wx-visitorHit.x)<visitorHit.w/2+4&&Math.abs(t.wy-lens()-visitorHit.y)<visitorHit.h/2+4){respond();return;}
 if(watching&&((t.body&&!t.body.type.voice)||t.aimHit))return;
 touches.set(id,t);
 if(gesture?.rotationSession){
  const g=gesture;
  if(!g.released&&!g.invalid&&g.points.length===1&&touches.size===2){g.points.push(t);g.rotating=true;g.bearing=Math.hypot(t.endX-g.points[0].endX,t.endY-g.points[0].endY)>=12?rotationBearing(...g.points):null;}
  else {g.invalid=true;g.rotating=false;}
  return;
 }
 if(!gesture){
  // Allow a second directional tap in empty space, but never use an aim
  // hit as a stack tap. Suspend the pending decision while a tap is down.
  if(t.aimHit)clearStackTaps();
  else if(stackTaps.length)clearTimeout(stackTapTimer);
  gesture={touch:typeof id==='number',origin:lens(),canLook:patrolReady(),points:[],moved:false,held:false,mode:powerMode,route:t.body?'stack':t.aimHit?'aim':'empty',started:performance.now()};
 }
 const g=gesture;g.points.push(t);stopGestureTimers();
 if(g.points.length>1){
  dragging=false;lastAimTap=null;clearStackTaps();releaseDirectPaw();
  if(g.points.length===2&&g.route==='aim'&&!g.mode&&!g.held&&!g.released&&phase==='aim'&&!goalCount){
   g.rotationSession=true;g.rotating=true;g.bearing=Math.hypot(g.points[1].endX-g.points[0].endX,g.points[1].endY-g.points[0].endY)>=12?rotationBearing(...g.points):null;
  }else{g.invalid=true;g.rotating=false;}
  return;
 }
 if(g.route==='stack'&&(!g.mode||g.mode==='paw')){
  g.holdMs=g.mode==='paw'?BUTTON_PAW_MS:stackTaps.length?220:DIRECT_PAW_MS;
  gestureTimer=setTimeout(()=>activatePaw(g,t),g.holdMs);
 }
 if(g.route==='aim'&&!g.mode)dragging=true;
}
function patrolReady(){
 return phase==='aim'&&!rocking&&!goalCount&&!returning&&bodies.slice(1).every(b=>
  lastSupport.has(b)&&Math.hypot(b.vx,b.vy)<12&&Math.abs(b.w)<.24);
}
function movePractice(e,id,ending=false){
 if(browsing())return;
 const t=touches.get(id),g=gesture;if(!t||!g)return;
 t.endX=e.clientX;t.endY=e.clientY;const distance=Math.hypot(t.endX-t.x,t.endY-t.y);
 if(g.route==='empty'&&g.canLook&&!patrolReady())g.canLook=false;
 if(g.route==='empty'&&g.canLook&&g.points.length===1&&!g.invalid&&camera<-.1){
  const dy=t.endY-t.y;
  if(g.inspect||(Math.abs(dy)>8&&Math.abs(dy)>Math.abs(t.endX-t.x))){
   if(!g.inspect){g.inspect=g.moved=true;clearStackTaps();lastAimTap=null;}
   const y=clamp(g.origin-dy*(H+extra)/canvas.getBoundingClientRect().height,camera,0);
   inspectY=y<=camera+.5?null:y;return;
  }
 }
 if(!ending&&g.held&&g.nudge&&g.points.length===1&&!g.invalid)g.nudge();
 if(distance>TAP_SLOP){g.moved=true;lastAimTap=null;clearStackTaps();if(!g.held)clearTimeout(gestureTimer);}
 if(g.moved&&!g.held&&!g.mode&&g.route==='stack'&&g.points.length===1&&!g.invalid)strokeCat(t,e);
 if(g.rotationSession){if(g.rotating)rotatePractice(g);return;}
 if(g.points.length===1&&dragging&&g.route==='aim'&&!g.held&&g.moved)aimX(pointer(e).x+t.offset);
}
function ensurePower(mode){if(powerMode!==mode)choosePower(mode);return powerMode===mode;}
function finishPractice(e,id){
 if(browsing()){if(browseDrag?.id===id)browseDrag=null;return;}
 const t=touches.get(id),g=gesture;if(!t||!g)return;
 movePractice(e,id,true);touches.delete(id);stopGestureTimers();dragging=false;releaseDirectPaw();
 if(g.rotationSession){
  g.rotating=false;g.bearing=null;lastAimTap=null;clearStackTaps();
  if(t===g.points[0])g.released=true;
  else if(t===g.points[1])g.points.splice(1,1);
  if(!touches.size)gesture=null;
  return;
 }
 g.released=true;
 if(touches.size)return;
 gesture=null;if(!validGesture()||g.invalid){lastAimTap=null;clearStackTaps();return;}
 if(g.held||g.points.length>1){clearStackTaps();lastAimTap=null;return;}
 if(g.inspect)return;
 if(g.moved||performance.now()-g.started>=(g.holdMs??BUTTON_PAW_MS)){clearStackTaps();return;}
 if(g.route==='stack'&&t.body&&bodies.includes(t.body)){
  lastAimTap=null;
  // Explicit button-selected tools keep their original single-tap behavior.
  if(powerMode==='blast'){clearStackTaps();detonate(t.body);}
  else if(powerMode==='ice'){clearStackTaps();weld(t.body);}
  else recordStackTap(t);
  return;
 }
 // An empty tap exits an already selected nudge, taking priority over queued stack taps.
 if(g.route==='empty'&&powerMode==='paw'&&pawTarget){lastAimTap=null;cancelPower();message('已完成微調');return;}
 if(g.route==='empty'&&stackTaps.length){lastAimTap=null;recordStackTap(t);return;}
 if(g.route==='aim'&&!powerMode&&phase==='aim'&&!goalCount&&activePiece()===t.aimPiece&&placingReward===t.aimReward){
  clearStackTaps();const now=performance.now(),prev=lastAimTap;
  if(prev&&now-prev.time<=DOUBLE_TAP_MS&&prev.piece===t.aimPiece&&prev.reward===t.aimReward&&Math.hypot(t.x-prev.x,t.y-prev.y)<=DOUBLE_TAP_RADIUS){lastAimTap=null;drop();}
  else lastAimTap={time:now,x:t.x,y:t.y,piece:t.aimPiece,reward:t.aimReward};
 }else{lastAimTap=null;clearStackTaps();}
}
// An explicit UI action cancels any queued gesture before running its handler.
document.addEventListener('pointerdown',e=>{if(e.target!==canvas)clearGesture();},true);
// Safari may synthesize native pinch gestures separately from TouchEvents.
for(const name of ['gesturestart','gesturechange','gestureend'])canvas.addEventListener(name,e=>e.preventDefault(),{passive:false});
canvas.addEventListener('touchstart',e=>{e.preventDefault();for(const t of e.changedTouches)startPractice(t,t.identifier);},{passive:false});
canvas.addEventListener('touchmove',e=>{e.preventDefault();for(const t of e.changedTouches)movePractice(t,t.identifier);},{passive:false});
canvas.addEventListener('touchend',e=>{e.preventDefault();for(const t of e.changedTouches)finishPractice(t,t.identifier);},{passive:false});
canvas.addEventListener('touchcancel',e=>{e.preventDefault();clearGesture();},{passive:false});
// Ignore touch-generated PointerEvents to avoid running a selected tool twice.
canvas.addEventListener('pointerdown',e=>{
 if(e.pointerType==='touch'||e.button!==0)return;
 e.preventDefault();try{canvas.setPointerCapture(e.pointerId)}catch{}startPractice(e,'p'+e.pointerId);
});
canvas.addEventListener('pointermove',e=>{if(e.pointerType==='touch')return;if(powerMode&&!gesture){const p=pointer(e);hoverBody=atBody(p.x,p.y);}movePractice(e,'p'+e.pointerId);});
canvas.addEventListener('pointerup',e=>{if(e.pointerType!=='touch')finishPractice(e,'p'+e.pointerId);});
for(const event of ['pointercancel','lostpointercapture'])canvas.addEventListener(event,e=>{if(e.pointerType!=='touch'&&(touches.has('p'+e.pointerId)||browseDrag?.id==='p'+e.pointerId))clearGesture();});
canvas.addEventListener('pointerleave',()=>hoverBody=null);
window.addEventListener('blur',clearGesture);document.addEventListener('visibilitychange',()=>{lastTs=0;timeClockAt=0;if(document.hidden){clearGesture();if(returning)returning.place=false;}});
$('play').addEventListener('contextmenu',e=>e.preventDefault());
let keyboardRotated=false;
window.addEventListener('keydown',e=>{
 if(!playing)return;if(!$('sheet').hidden){if(e.key==='Escape'&&!$('choice').hidden){e.preventDefault();panel();}return;}if(browsing()&&e.key==='Escape'){e.preventDefault();leaveBrowse();return;}if(!netAct())return;if(rewardMenuOpen&&e.key!=='Escape'&&e.key!=='g')return;if(e.target.matches('input,select,textarea'))return;
 if(e.repeat&&(e.key==='ArrowUp'||e.key==='ArrowDown'))keyboardRotated=true;
 let commands={ArrowLeft:()=>powerMode==='paw'&&pawTarget?pushPaw(-1,e.repeat?76:9,e.repeat):aimX(aim-(e.repeat?5:1)),ArrowRight:()=>powerMode==='paw'&&pawTarget?pushPaw(1,e.repeat?76:9,e.repeat):aimX(aim+(e.repeat?5:1)),ArrowUp:()=>rotate(e.repeat?3:1),ArrowDown:()=>rotate(e.repeat?-3:-1),' ':drop,i:useIce,b:useBlast,p:usePaw,g:useGuard,Escape:()=>{if(placingReward)chooseReward(placingReward);else if(powerMode)cancelPower();else{rewardMenuOpen=false;updatePowers();}}};
 if(commands[e.key]){e.preventDefault();commands[e.key]();}else if(e.key.toLowerCase()==='r')ask(restart);
});
window.addEventListener('keyup',e=>{if(e.key==='ArrowUp'||e.key==='ArrowDown'){if(keyboardRotated)snapAngle();keyboardRotated=false;}});
$('sound').addEventListener('change',()=>{if($('sound').checked)unlockAudio();});
function positionCompactPreview(){
 if(!$('sheet').classList.contains('compact-preview'))return;
 const r=$('pick').getBoundingClientRect(),m=$('sheet').getBoundingClientRect();
 $('sheet').style.setProperty('--preview-top',`${Math.max(0,r.bottom-m.top+4)}px`);
}
window.addEventListener('resize',positionCompactPreview);
function panel(id){
 if(id&&returning)returning.place=false;
 if(rewardMenuOpen){rewardMenuOpen=false;updatePowers();}
 clearGesture();
 stopHold();dragging=false;
 const compact=id==='choice'&&!free;
 $('sheet').classList.toggle('compact-preview',compact);
 $('sheet').hidden=!id;
 if(compact)positionCompactPreview();
 for(const el of document.querySelectorAll('#sheet article>div'))el.hidden=el.id!==id;
}
// Round 5.18: best-effort screen wake lock, local only. Never blocks the game.
const screenKeep=(()=>{
 let enabled=false,suspended=false,epoch=0,lock=null,pending=false,lastTry=-Infinity,lastStatus='',warned=false,hint=null,hintTimer=0;
 const wanted=()=>enabled&&!suspended&&!document.hidden;
 function note(status){
  if(lastStatus===status)return;lastStatus=status;
  if(netMode)globalThis.NekoOnline?.wakeEvent?.(status);
 }
 function hideHint(){clearTimeout(hintTimer);if(hint)hint.hidden=true;}
 function warn(){
  if(warned||!wanted())return;warned=true;
  if(!hint){
   hint=document.createElement('div');hint.id='wakeHint';hint.setAttribute('role','status');
   hint.style.cssText='position:fixed;z-index:9998;top:58px;left:50%;transform:translateX(-50%);width:max-content;max-width:85vw;padding:7px 12px;background:#f9f3e5;color:#64533e;border:1px solid #c9b794;border-radius:12px;box-shadow:0 2px 7px #48351c20;font:12px/1.5 sans-serif;text-align:center;pointer-events:none';
   hint.textContent='無法自動防休眠，請留意螢幕自動鎖定。';document.body.append(hint);
  }
  hint.hidden=false;hintTimer=setTimeout(hideHint,4800);
 }
 function release(){
  const old=lock;lock=null;
  if(old&&!old.released){try{Promise.resolve(old.release()).catch(()=>{});}catch{}}
 }
 async function request(force=false){
  if(!wanted()||pending||(lock&&!lock.released))return;
  if(!force&&performance.now()-lastTry<3000)return;
  lastTry=performance.now();
  if(!navigator.wakeLock?.request){note('unsupported');warn();return;}
  const ticket=epoch;pending=true;
  try{
   const next=await navigator.wakeLock.request('screen');
   if(!wanted()||ticket!==epoch){try{await next.release();}catch{}return;}
   if(next.released){note('released');warn();return;}
   lock=next;note('granted');hideHint();
   next.addEventListener('release',()=>{
    if(lock!==next)return;
    lock=null;note('released');if(wanted())warn();
   },{once:true});
  }catch{
   if(wanted()&&ticket===epoch){note('denied');warn();}
  }finally{
   pending=false;
   // A new foreground session may have started while the old request was pending.
   if(wanted()&&ticket!==epoch)void request(true);
  }
 }
 function set(active){
  if(enabled===active)return;
  enabled=active;epoch++;warned=false;lastStatus='';lastTry=-Infinity;
  if(active)void request(true);else{release();hideHint();}
 }
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden){epoch++;release();hideHint();if(enabled)note('hidden');}
  else void request(true);
 });
 window.addEventListener('pagehide',()=>{suspended=true;epoch++;release();hideHint();});
 window.addEventListener('pageshow',()=>{suspended=false;void request(true);});
 window.addEventListener('focus',()=>void request());
 for(const event of ['pointerdown','touchend','keydown'])window.addEventListener(event,()=>void request(),{passive:true,capture:true});
 return {set};
})();
function play(mode,testStage=0){localTestStage=testStage;avatars=[0,1,2,3];free=mode;players=mode?1:players;playing=true;unlockAudio();screenKeep.set(true);panel();$('home').hidden=true;$('play').hidden=false;restart();fitStage();draw()}
function home(){localTestStage=0;resetShot();if(netMode&&!netApplying){bridge()?.leave();return;}playing=false;screenKeep.set(false);resetBrowse();panel();$('play').hidden=true;$('home').hidden=false;preloader.kick()}
function ask(fn){$('question').textContent=fn===home?'回到首頁？':'重新開始？';panel('confirm');$('yes').onclick=()=>{panel();fn()}}
$('free').onclick=()=>play(true);
for(const [id,stage] of [['testStage2',1],['testStage3',2]])$(id).onclick=()=>{players=1;play(false,stage);};
$('challenge').onclick=()=>panel('challengeModes');
$('single').onclick=()=>{free=false;players=1;$('localPlayerSelect').hidden=true;restart();$('record').textContent=(best?'單人最佳　'+best+' 個 · ':'')+'3 次救援';panel('setup');};
$('localMultiplayer').onclick=()=>{free=false;players=2;$('localPlayerSelect').hidden=false;restart();$('record').textContent='每人 1 次救援';panel('setup');};
$('setupBack').onclick=()=>panel('challengeModes');
$('begin').onclick=()=>play(false);
$('close').onclick=$('resume').onclick=$('got').onclick=()=>panel();
$('leave').onclick=home;
$('homeBtn').onclick=()=>ask(home);$('reset').onclick=()=>ask(restart);
$('no').onclick=$('menu').onclick=()=>panel('pause');
$('help').onclick=()=>{$('guide').querySelectorAll('p')[0].textContent='上下拖曳空白處可巡視塔身，點頂部縮圖返回。拖曳上方待放置物件，第一指按住物件，第二指滑動旋轉，可反覆放開第二指再接續。單指點兩下放下；原有按鈕仍可使用。';$('guide').querySelectorAll('p')[1].textContent='在已堆好的貓身上快速來回滑動，可以嚕貓。短暫按住下方物件後左右挪移，手指放開即停止施力並解除光暈。若用挪移按鈕選取物件，仍可用左右三角形微調，輕點原物件、空白處或挪移按鈕解除。單指第一下點物件、第二下點方向，冰封該方向最接近的接觸物件；連點同一物件三下可爆破。雙擊會短暫等待第三下。原有道具按鈕仍可使用。';$('rules').textContent=free?'點右上方「下一個」剪影，查看或選擇下一個積木，也可切換目前積木。事件卡不限次數，黏黏球會吸附第一個接觸面，可輕推微調。斜板展開後持續有效。復原能退回最近一次操作前的穩定狀態。':'三關各有不同的天空訪客，輕點看看！點右上剪影可查看下一個積木，不能更換。每關放穩五個普通物件可得本關斜板。黏黏球累計第 32 個開始，每 10 個單獨發一顆，會黏住第一個接觸面，可局部微調。球和其餘木板全隊共用，可跨關保留。木板從累計第十個起每五個發一張。球和木板掉出不扣救援，使用後不換人。工具操作會計入回合時間。碰到彩帶後穩住 3 秒就過關，每位玩家增加 1 次救援。每回合 30 秒，時間到自動放下；通關後可回顧塔身、前往下一關或加碼。加碼再疊高 250 並穩住 3 秒，每人再獲得 1 次救援。失敗仍保留通關資格。';panel('guide')};
// Challenge: read-only preview. Practice: choose next or current piece.
let choiceTarget='next';
function previewPiece(){return placingReward||dropIsBonus?nowPiece:nextPiece;}
function refreshPreview(){
 const p=previewPiece();if(!p)return;
 const c=$('nextShape').getContext('2d');c.clearRect(0,0,112,88);
 const index=pieces.indexOf(p),[l,t,w,h]=p.artBounds,extra=p.kind==='cat'?4:p.kind==='case'?9:0;
 if(p.sprite?.naturalWidth||(!p.sprite&&atlas.naturalWidth)){if(p.sprite)c.drawImage(p.sprite,56+l,44+t,w,h);else drawAtlasPiece(c,index,56+l-1,44+t-extra-1,w+2,h+extra+2);c.globalCompositeOperation='source-in';c.fillStyle='#24282b';c.fillRect(0,0,112,88);c.globalCompositeOperation='source-over';}
 else{c.save();c.translate(56,44);path(c,p.poly);c.fillStyle='#24282b';c.fill();c.restore();}
 $('pick').setAttribute('aria-label',free?'查看或選擇下一個積木':'查看下一個積木');
}
function showChoice(target='next'){
 choiceTarget=target;
 $('choiceTitle').textContent=target==='current'?'目前積木':'下一個積木';
 $('choiceTabs').hidden=!free;$('chooseCurrent').disabled=!!placingReward;
 $('chooseNext').setAttribute('aria-pressed',String(target==='next'));$('chooseCurrent').setAttribute('aria-pressed',String(target==='current'));
 $('chooseNext').classList.toggle('active',target==='next');$('chooseCurrent').classList.toggle('active',target==='current');
 $('catalog').hidden=!free;$('random').hidden=!free;$('previewDetail').hidden=free;
 if(free){const selected=target==='current'?nowPiece:previewPiece();for(const [i,e] of [...$('catalog').children].entries()){e.classList.toggle('chosen-piece',pieces[i]===selected);e.setAttribute('aria-pressed',String(pieces[i]===selected));}}
 else{const c=$('detailArt').getContext('2d');c.clearRect(0,0,300,220);art(c,previewPiece(),150,110,0,false,Math.min(2.5,190/previewPiece().artBounds[3],previewPiece().stage===undefined?Infinity:280/previewPiece().artBounds[2]));}
}
$('pick').onclick=()=>{if(phase!=='aim'||powerMode||goalCount)return;showChoice();panel('choice');};
$('sheet').addEventListener('click',e=>{if(! $('choice').hidden&&(e.target===$('sheet')||(!free&&e.target.closest('#previewDetail'))))panel();});
$('chooseNext').onclick=()=>{if(free)showChoice('next');};
$('chooseCurrent').onclick=()=>{if(free&&!placingReward)showChoice('current');};
function pick(p){if(!free||phase!=='aim'||powerMode||goalCount||$('choice').hidden)return;
 if(choiceTarget==='current'){if(placingReward)return;nowPiece=p;aim=210;angle=0;}
 else if(placingReward)nowPiece=p;else nextPiece=p;
 panel();updateUI();message(choiceTarget==='current'?'左右拖曳，調整落點':'已選好下一個積木');
}
$('random').onclick=()=>{if(free&&!$('choice').hidden)pick(randPiece());};
function catalog(){
 $('catalog').replaceChildren();
 for(const piece of pieces){let item=document.createElement('button'),pic=document.createElement('canvas');pic.width=206;pic.height=148;art(pic.getContext('2d'),piece,103,74,0,false,Math.min(1.75,130/piece.artBounds[3]));item.append(pic);item.setAttribute('aria-label',piece.name);item.onclick=()=>pick(piece);$('catalog').append(item);}
}
function rewardArt(){for(const k of Object.keys(rewardMeta)){const c=$('reward-'+k).querySelector('canvas').getContext('2d');c.clearRect(0,0,180,100);
 if(k==='guard'){c.save();c.translate(90,47);wood(c,-25,10,50,9);for(const sign of [-1,1]){c.save();c.translate(sign*43,0);c.rotate(sign*-.62);wood(c,-24,-4,48,9);c.restore();}c.restore();}
 else art(c,rewardPieces[k],90,k==='plank'||k==='cross'?50:47,0,false,k==='gel'?2.48:k==='cross'?.76:.8);
 }}
function refreshAtlas(){catalog();refreshPreview();if(!$('choice').hidden)showChoice(choiceTarget);}
for(const p of pieces)if(p.sprite){p.sprite.onload=()=>{const i=pieces.indexOf(p),pic=$('catalog').children[i]?.querySelector('canvas');if(pic){const c=pic.getContext('2d');c.clearRect(0,0,pic.width,pic.height);art(c,p,103,74,0,false,Math.min(1.75,130/p.artBounds[3]))}if(previewPiece()===p){refreshPreview();if(!$('choice').hidden)showChoice(choiceTarget)}};p.sprite.src='./assets/'+p.kind+'.webp';}
if(atlas.complete)refreshAtlas();else atlas.onload=refreshAtlas;
rewardArt();
$('backstep').onclick=()=>{if(!free||!undo)return;checkpoint=undo;undo=null;restoreCheckpoint();phase='aim';dropBody=null;impact=false;dropIsBonus=false;placingReward=null;rewardMenuOpen=false;stableTime=0;angle=0;aim=210;rocking=false;effects=[];cancelPower();message('已回到上次穩定狀態')};
function speaker(){let on=$('sound').checked;$('audio').innerHTML='<svg viewBox="0 0 24 24" width="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M3 9h4l5-4v14l-5-4H3z"/><path d="'+(on?'M16 8q4 4 0 8M19 5q7 7 0 14':'M16 9l6 6m0-6-6 6')+'"/></svg>';$('audio').setAttribute('aria-pressed',on)}
$('audio').onclick=()=>{$('sound').checked=!$('sound').checked;speaker();if($('sound').checked)unlockAudio();else if(ac){discardLoop();cutTune();if(ac.state!=='closed')ac.suspend().catch(()=>{})}};
for(let i=0;i<15;i++){let p=document.createElement('i');p.style.cssText='left:'+((i*37)%110)+'%;animation-delay:-'+i*1.71+'s;animation-duration:'+(9+i%6)+'s';$('petals').append(p)}
speaker();restart();frame=requestAnimationFrame(animate);

// Round 5.16: serialize the original game state, never simulate a second world on observers.
const wireTypes=[...pieces.slice(0,basePieceCount),rewardPieces.plank,boardCap,boardStem,archCap,archLeg,crossBeam,crossArm,rewardPieces.gel,pinnedGel,...pieces.slice(basePieceCount,basePieceCount+6),...souvenirParts,...pieces.slice(basePieceCount+6)];
const typeId=t=>wireTypes.indexOf(t);
const idOf=b=>{if(!b)return 0;if(!b._nid)b._nid=++netSeq;return b._nid;};
const vals=()=>({clock,clockRunning,clockWaiting,turnSerial,players,player,lastPlayer,score,successfulDrops,cardDrops,goalHeight,selectedGoal,goalReached,goalHold,goalCount,goalProgress,clearedGoals,stageIndex,challengeKind,stageQualified,turnConsumed,guardActive,placingReward,dropIsBonus,phase,camera,viewGoal,lead,trail,aim,angle,pendingTime,stableTime,impact,contactSoundPlayed,rocking,timeScale,contactAge,overTime});
function encodeCheckpoint(c){
 if(!c)return null;
 return {...c,pieces:c.pieces.map(v=>({...v,type:typeId(v.type)})),nowPiece:typeId(c.nowPiece),nextPiece:typeId(c.nextPiece),bag:c.bag.map(typeId)};
}
function decodeCheckpoint(c){
 if(!c)return null;
 return {...c,pieces:c.pieces.map(v=>({...v,type:wireTypes[v.type]})),nowPiece:wireTypes[c.nowPiece],nextPiece:wireTypes[c.nextPiece],bag:c.bag.map(i=>wireTypes[i])};
}
function exportState(){
 const list=bodies.slice(1),tokens=new Map();
 const rows=list.map(b=>{if(b.structureId&&!tokens.has(b.structureId))tokens.set(b.structureId,idOf(b));return [idOf(b),typeId(b.type),b.x,b.y,b.angle,b.vx,b.vy,b.w,b.counted?1:0,b.bonus?1:0,b.structureId?tokens.get(b.structureId):0];});
 return {...vals(),gravel:stonesState(),lossPending,bird:bird?{...bird}:null,birdWait,eagleHigh,eagleSeen,serial,avatars:avatars.slice(0,players),rows,bonds:bonds.map(p=>p.map(idOf)),links:structureLinks.map(p=>p.map(idOf)),support:list.filter(b=>lastSupport.has(b)).map(idOf),dropId:idOf(dropBody),lives:lives.slice(),rewards:rewards.slice(),earned:[...earned],now:typeId(nowPiece),next:typeId(nextPiece),bag:bag.map(typeId),checkpoint:encodeCheckpoint(checkpoint),effects:effects.map(e=>({...e})),sounds:netSounds.slice(),soundSeq:netSoundSeq,idSeq:netSeq,notice:$('notice').textContent,noticeKind:$('notice').className.replace('notice ','')};
}
function validateState(s){
 return s&&validPebbles(s.gravel)&&(!s.checkpoint||validPebbles(s.checkpoint.gravel))&&typeof s.lossPending==='boolean'&&(!s.lossPending||s.phase==='resolve')&&Number.isSafeInteger(s.stageIndex)&&s.stageIndex>=0&&['main','bonus'].includes(s.challengeKind)&&typeof s.stageQualified==='boolean'&&typeof s.turnConsumed==='boolean'&&Array.isArray(s.avatars)&&s.avatars.length===s.players&&new Set(s.avatars).size===s.players&&s.avatars.every(i=>Number.isInteger(i)&&i>=0&&i<10)&&[2,3,4].includes(s.players)&&Number.isInteger(s.player)&&s.player>=0&&s.player<s.players&&['aim','fall','resolve','won','over'].includes(s.phase)&&Array.isArray(s.rows)&&s.rows.length<=163&&s.rows.every(b=>Array.isArray(b)&&b.length===11&&b.every(Number.isFinite)&&b[0]>0&&wireTypes[b[1]])&&new Set(s.rows.map(b=>b[0])).size===s.rows.length&&pieces.includes(wireTypes[s.now])&&pieces.includes(wireTypes[s.next])&&Array.isArray(s.bag)&&s.bag.every(i=>pieces.includes(wireTypes[i]))&&Array.isArray(s.bonds)&&Array.isArray(s.links)&&Array.isArray(s.lives)&&s.lives.length===s.players&&s.lives.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100000)&&Number.isFinite(s.clock)&&s.clock>=0&&s.clock<=30&&typeof s.clockRunning==='boolean'&&typeof s.clockWaiting==='boolean'&&Number.isSafeInteger(s.turnSerial)&&s.turnSerial>=0&&Number.isSafeInteger(s.cardDrops)&&s.cardDrops>=0&&s.cardDrops<=1000000&&Array.isArray(s.rewards)&&s.rewards.length<=100000&&s.rewards.every(k=>Object.hasOwn(rewardMeta,k))&&['camera','lead','trail','viewGoal','aim','angle','goalHeight','goalProgress','goalHold','goalCount','score','idSeq','soundSeq'].every(k=>Number.isFinite(s[k]));
}
let observerGeometry=null;
function sameRows(a,b){return a===b||a.length===b.length&&a.every((r,i)=>r.length===b[i].length&&r.every((v,j)=>v===b[i][j]));}
function loadState(s,observer=false,preview=null,restored=false){
 if(!validateState(s))throw Error('遊戲資料不完整');
 lossPending=s.lossPending;quietSample=null;if(!observer||!sameRows(stonesState(),s.gravel))loadStones(s.gravel);
 const was=phase,prevStage=stageIndex,prevGuard=guardActive,prevTurn=turnSerial,prevPlayer=player,prevReward=placingReward,oldPaw=pawTarget?._nid,oldHover=hoverBody?._nid,prior=new Map(bodies.slice(1).map(b=>[b._nid,b]));
 if(lossPending||!observer||player!==s.player||turnSerial!==s.turnSerial||s.phase==='over'||s.phase==='won'){
  if(powerMode||gesture)clearGesture();powerMode=null;pawTarget=null;hoverBody=null;directPaw=false;rewardMenuOpen=false;
 }
 netApplying=true;
 try{
 ({clock,clockRunning,clockWaiting,turnSerial,players,player,lastPlayer,score,successfulDrops,cardDrops,goalHeight,selectedGoal,goalReached,goalHold,goalCount,goalProgress,clearedGoals,stageIndex,challengeKind,stageQualified,turnConsumed,guardActive,placingReward,dropIsBonus,phase,camera,viewGoal,lead,trail,aim,angle,pendingTime,stableTime,impact,contactSoundPlayed,rocking,timeScale,contactAge,overTime}=s);
 if(!observer){timeClockAt=0;clockTick=Math.min(6,Math.ceil(clock));}else if(was==='aim'&&clock===0&&phase==='fall'){timeoutUntil=performance.now()+950;if(bridge()?.myTurn()){panel();}}
 if(prevStage!==stageIndex)preloader.kick();
 if(!observer||prevStage!==stageIndex||phase==="won")resetShot();
 else if(was==="over"&&phase!=="over"){const from=fallShot?.y;resetShot();resumeShot(from)}
 if(prevStage!==stageIndex||terminal()||!observer)resetLens();
 else if(prevTurn!==turnSerial&&bridge()?.myTurn())returnTop();
 if(browsing()&&(phase!=='won'||prevStage!==stageIndex||prevTurn!==turnSerial))resetBrowse();avatars=s.avatars.slice();
 nowPiece=wireTypes[s.now];nextPiece=wireTypes[s.next];bag=s.bag.map(i=>wireTypes[i]);lives=s.lives.slice();rewards=s.rewards.slice();earned=new Set(s.earned);
 if(!base){bodies=[];setBase();}else if(!observer||prevGuard!==guardActive)setRamps();
 const unchanged=observer&&observerGeometry&&prevStage===stageIndex&&prevGuard===guardActive&&sameRows(observerGeometry.rows,s.rows)&&sameRows(observerGeometry.bonds,s.bonds)&&sameRows(observerGeometry.links,s.links)&&bodies.length===s.rows.length+1;
 const ids=new Map(),tokens=new Map();
 if(unchanged){for(const b of bodies.slice(1))ids.set(b._nid,b);}
 else {
 bodies=[base,...s.rows.map(([id,k,x,y,a,vx,vy,w,counted,bonus,structure])=>{
  let b=observer?prior.get(id):null;
  if(!b||b.type!==wireTypes[k])b=pieceBody(wireTypes[k],x,y,a);
  Object.assign(b,{_nid:id,x,y,angle:a,vx,vy,w,counted:!!counted,bonus:!!bonus,group:null});
  if(structure){if(!tokens.has(structure))tokens.set(structure,b.structureId||{});b.structureId=tokens.get(structure);}else b.structureId=null;
  ids.set(id,b);b.update();return b;
 })];
 const refs=a=>a.map(p=>p.map(i=>ids.get(i))).filter(p=>p.every(Boolean));
 bonds=refs(s.bonds);structureLinks=refs(s.links);const links=[...bonds,...structureLinks],unseen=new Set(bodies.slice(1));
 while(unseen.size){const a=unseen.values().next().value,part=[a];unseen.delete(a);for(let i=0;i<part.length;i++)for(const [u,v] of links){const q=u===part[i]?v:v===part[i]?u:null;if(q&&unseen.delete(q))part.push(q);}if(part.length>1)joinGroup(part);}
 }
 observerGeometry=observer?{rows:s.rows,bonds:s.bonds,links:s.links}:null;
 dropBody=ids.get(s.dropId)||null;lastSupport=new Set([base,...s.support.map(i=>ids.get(i)).filter(Boolean)]);
 bird=s.bird?{...s.bird}:null;birdWait=s.birdWait??35;eagleHigh=!!s.eagleHigh;eagleSeen=!!s.eagleSeen;serial=s.serial||0;netSeq=s.idSeq;netSoundSeq=s.soundSeq;netSounds=s.sounds||[];
 if(observer&&gesture?.canLook&&!patrolReady())gesture.canLook=false;
 if(!observer){checkpoint=decodeCheckpoint(s.checkpoint);landingFx.clear();gelMotion.clear();compression.clear();iceContactTime.clear();acc=0;}
 effects=s.effects||[];
 if(observer&&powerMode){pawTarget=ids.get(oldPaw)||null;hoverBody=ids.get(oldHover)||null;if(oldPaw&&!pawTarget&&directPaw){powerMode=null;directPaw=false;clearGesture();}}
 if(observer&&preview&&phase==='aim'&&s.turnSerial===prevTurn&&s.player===prevPlayer&&s.placingReward===prevReward){aim=preview.x;angle=preview.a;}
 if(!powerMode)message(s.notice||'',s.noticeKind||'');
 $('goalCountdown').hidden=!goalCount;$('countNum').textContent=goalCount||3;$('goalCountdown').style.setProperty('--remaining',Math.max(0,1-goalHold/3)*360+'deg');
 const ui=JSON.stringify([lossPending,players,player,stageIndex,challengeKind,stageQualified,avatars,turnSerial,clockWaiting,score,nowPiece.name,nextPiece.name,placingReward,phase,lives,rewards,guardActive,goalCount,goalProgress,goalHeight,bodies.length,powerMode]);
 if(!observer||netUiKey!==ui){netUiKey=ui;updateUI();}else updateAngle();
 if(terminal())renderEndPanel();else{$('gameOver').hidden=true;$('rescueChoices').dataset.netKey='';}
 if(observer&&!restored&&was!=='won'&&phase==='won'){if(allClear())finishJourney();else celebrate();}
 }finally{netApplying=false;netDisable();}
}
function enterOnline(n,goal,s=null,chosen=null){
 netApplying=true;try{
  observerGeometry=null;localTestStage=0;netMode=true;free=false;players=n;avatars=chosen||s?.avatars||[0,1,2,3];selectedGoal=500;netUiKey='';netSeq=0;netSoundSeq=0;netSounds=[];
  playing=true;unlockAudio();screenKeep.set(true);panel();$('home').hidden=true;$('play').hidden=false;document.body.classList.add('network-play');
  restart();fitStage();if(s)loadState(s,!netHost(),null,true);draw();
 }finally{netApplying=false;netDisable();}
}
function exitOnline(){netApplying=true;try{netMode=false;document.body.classList.remove('network-play');home();$('reset').disabled=$('again').disabled=$('continueGame').disabled=false;for(const id of ['pawLeft','pawRight','reward-guard','reward-plank','reward-tee','reward-arch','reward-cross','reward-gel'])$(id).disabled=false;}finally{netApplying=false;}}
function executeRemote(kind,a){
 netApplying=true;
 try{
 if(kind==='aim'&&a.target==='bird'){
  if(phase!=='aim'||terminal()||goalCount||!bird||bird.mode==='leave'||bird.serial!==a.serial)return false;
  flyAway(true);return true;
 }
 if(kind==='aim'||kind==='drop'){
  if(phase!=='aim'||powerMode||goalCount||!Number.isFinite(a.x)||!Number.isFinite(a.a))return false;
  aim=clamp(a.x,50,370);angle=Math.atan2(Math.sin(a.a),Math.cos(a.a));updateAngle();if(kind==='drop')drop();return true;
 }
 if(kind==='rescue'){if(rescueAllowed(a.i)){rescue(a.i);return true;}return false;}
 if(lossPending||terminal()||goalCount||!free&&clock<=0)return false;
 if(kind==='reward'){if(!Object.hasOwn(rewardMeta,a.key)||phase!=='aim'||!usableRewards().includes(a.key))return false;chooseReward(a.key);return true;}
 const b=bodies.find(b=>b._nid===a.id&&b!==base);if(!b)return false;
 if(kind==='ice'){
  const other=bodies.find(b=>b._nid===a.other&&b!==base);if(!other||(a.directional?!canPair(b,other):iceSupport(b)!==other))return false;
  powerMode='ice';weld(b,other);return true;
 }
 if(kind==='blast'){powerMode='blast';detonate(b);return true;}
 if(kind==='paw'&&[-1,1].includes(a.dir)&&Number.isFinite(a.strength)){powerMode='paw';pawTarget=b;pushPaw(a.dir,clamp(a.strength,1,102),!!a.repeat);powerMode=null;pawTarget=null;updateUI();return true;}
 return false;
 }finally{netApplying=false;netDisable();}
}
globalThis.NekoGame461={enter:enterOnline,exit:exitOnline,export:exportState,load:loadState,valid:validateState,execute:executeRemote,
 state:()=>({player,phase,goal:goalHeight,selectedGoal,players,aim,angle,turnSerial,clock,clockRunning,clockWaiting,goalCount,stageQualified,challengeKind,lastPlayer:failedPlayer()}),rescueAllowed,viewReady,setClock:(remaining,running,waiting)=>{clock=remaining;clockRunning=running;clockWaiting=waiting;},sound:(t,n,id,flat)=>sound(t,n,id,flat),ui:()=>{updateUI();netDisable();},panel:()=>{clearGesture();panel();},
 lobby:()=>{panel('onlineLobby');unlockAudio();},reset:()=>{netApplying=true;try{restart();}finally{netApplying=false;netDisable();}}
};
$('online').onclick=()=>{panel('onlineLobby');unlockAudio();bridge()?.open();};
// Full-screen game: disable browser magnification, not in-game two-finger rotation.
document.addEventListener('dblclick',e=>{if(!e.target.closest('input,textarea'))e.preventDefault();},{passive:false});
for(const ev of ['gesturestart','gesturechange','gestureend'])document.addEventListener(ev,e=>e.preventDefault(),{passive:false});
let blankTap=null;
document.addEventListener('touchend',e=>{
 if(e.defaultPrevented||e.target===canvas||e.target.closest('button,input,textarea,select,label,a')||e.touches.length||e.changedTouches.length!==1){blankTap=null;return;}
 const t=e.changedTouches[0],now=performance.now();
 if(blankTap&&now-blankTap.time<360&&Math.hypot(t.clientX-blankTap.x,t.clientY-blankTap.y)<45)e.preventDefault();
 blankTap={time:now,x:t.clientX,y:t.clientY};
},{passive:false});
const footer=document.querySelector('footer');
footer.addEventListener('touchstart',e=>{if(!e.target.closest('button')||e.touches.length>1)e.preventDefault();},{passive:false});
for(const ev of ['gesturestart','gesturechange','gestureend'])footer.addEventListener(ev,e=>e.preventDefault(),{passive:false});


preloader.start();
})();
