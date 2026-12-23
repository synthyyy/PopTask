'use strict';
document.addEventListener('keydown', event => {
  if (event.key === 'Tab') document.documentElement.classList.add('keyboard-nav');
}, true);
document.addEventListener('pointerdown', () => {
  document.documentElement.classList.remove('keyboard-nav');
}, true);
(() => {
const $ = id => document.getElementById(id);
const canvas = document.querySelector('canvas'), ctx = canvas.getContext('2d');
const storageKey = 'poptask.physics-lab.v1';
if (!bubblePhysics.compliance && navigator.serviceWorker) {
  // An older PopTask service worker may serve its cached solver on first visit.
  navigator.serviceWorker.addEventListener('controllerchange',()=>location.reload(),{once:true});
  $('help').textContent='物理演算を更新中です。切り替わらない場合はオンラインで再読み込みしてください。';
  navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(async registration=>{
    if (registration.active && !registration.installing) await registration.update();
    if (!registration.installing && !registration.waiting && !sessionStorage.getItem('labRetry163')) {
      sessionStorage.setItem('labRetry163','1');
      location.reload();
    }
  }).catch(()=>{});
  return;
}
const sizes = ['large','medium','small'];
const initial = {
  look:'original',
  gloss:{effect:'normal',lightSpeed:1.5,brightness:1.5,spotSize:1},
  burst:{shrinkDurationMs:100,expandDurationMs:150,shrinkScale:.2,expandScale:1.5},
  rebound: {...REBOUND_CONFIG},
  ...Object.fromEntries(sizes.map((size,i) => [size, {
    ...DRAG_DEFORMATION_CONFIG, compliance:bubblePhysics.compliance[2-i]
  }]))
};
let draft = structuredClone(initial), presets = [];
function status(message) { $('status').textContent=message; }
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved) {
    ({draft,presets}=saved);
    for (const settings of [draft,...presets.map(p=>p.data)]) {
      settings.look ??= initial.look;
      settings.gloss ??= {...initial.gloss};
      settings.burst ??= {...initial.burst};
    }
  }
} catch { status('端末の保存データを読み込めませんでした'); }
function persist() {
  try { localStorage.setItem(storageKey, JSON.stringify({draft,presets})); }
  catch { status('端末に保存できません。JSONをコピーしてください'); }
}
let mode=0, scene=0, compare=1, size=0;
function buttons(id,index) {
  [...$(id).children].forEach((button,i)=>button.setAttribute('aria-pressed',i===index));
}
function bind(id,selected,onChange) {
  buttons(id,selected);
  [...$(id).children].forEach((button,i)=>button.onclick=()=>{
    buttons(id,i);
    onChange(i);
  });
}
const effects=['normal','orbit','sweep','pulse','still','off'];
const gloss=()=> (compare ? draft : initial).gloss;
const solo=()=>mode===3 && $('solo').checked;
function apply() {
  buttons('effects',effects.indexOf(draft.gloss.effect));
  buttons('looks',looks.findIndex(([key])=>key===draft.look));
  Object.assign(REBOUND_CONFIG,(compare ? draft : initial).rebound);
  document.querySelector('textarea').hidden=true;
}
const groups=[
  ['押し込み・復元',[
    ['softness','押したときの柔らかさ',0,1.6,.01],
    ['minRadiusRatio','最小半径の比率',.08,.9,.01],
    ['compressionShrink','全体の縮み',0,1,.01],
    ['lateralStretch','横への膨らみ',0,.8,.01],
    ['deformationResponse','凹む速さ',.05,1,.01],
    ['recoveryResponse','元に戻る速さ',.005,.3,.005],
    ['growthPerFrame','復元速度の上限（px / フレーム）',.1,3,.05]
  ]],
  ['衝突・移動',[
    ['compliance','衝突時の柔らかさ',.1,3,.05],
    ['focus','凹みの集中度',1,8,.1],
    ['speed','漂う速さ',0,3,.05]
  ]],
  ['反発・揺れ（全サイズ共通）',[
    ['restitution','反発係数',0,1.2,.01],
    ['restoringForceMultiplier','復元力の倍率',0,4,.05],
    ['inertiaDurationMs','慣性の持続時間（ms）',100,4000,50],
    ['flexAmplitude','揺れの大きさ',0,.4,.01],
    ['flexDurationMs','揺れの持続時間（ms）',100,3000,50],
    ['flexDamping','揺れの減衰',.1,8,.1]
  ]]
];
const lightGroups=[['白い反射の調整',[
  ['lightSpeed','光の速さ',.1,4,.1],
  ['brightness','つやの強さ',0,2,.05],
  ['spotSize','光の大きさ',.25,2,.05]
]]];
const descriptions={
  lightSpeed:'光だけの再生倍率。本体は1.5倍です。静止とつやなしには影響しません。',
  brightness:'大きいほど白い反射がくっきり見えます。',
  spotSize:'小さくすると点のように光り、大きくすると広い範囲に光が広がります。',
  softness:'手で押し込んだときの凹みやすさ。大きいほど軽い押し込みで凹みます。',
  minRadiusRatio:'中心から凹んだ縁までの距離の下限。0.17なら元の半径の17%まで縮められます。',
  compressionShrink:'壁や隣のバブルに挟まれたとき、全体をどれだけ小さくするか。',
  lateralStretch:'押した方向と直角に広がる量。0なら横に伸びません。',
  deformationResponse:'指の押し込みに輪郭が追いつく速さ。大きいほどすぐ変形します。',
  recoveryResponse:'指を離した後、残った凹みを毎フレームどれだけ戻すか。大きいほど速く戻ります。',
  growthPerFrame:'一度に外へ戻れる距離。小さいと、復元を速く設定してもゆっくり戻ります。',
  compliance:'自動でぶつかったときの凹みやすさ。大きいほど深く凹みます。',
  focus:'小さいと広く平らに、大きいと接触点だけが局所的に凹みます。',
  speed:'自然に漂う速さ。本体の標準は1.3です。0でも衝突の勢いは残ります。',
  restitution:'衝突後の跳ね返る勢い。本体は0.86で、衝突するたびに勢いが弱まります。0で反発なし、1を超えると弱い衝突で加速します。',
  restoringForceMultiplier:'凹みを押し戻す力が跳ね返りに与える強さ。深く凹んだ衝突で違いが出ます。',
  inertiaDurationMs:'反発した後、余力で進む時間の目安。大きいほど長く進みます。',
  flexAmplitude:'ぶつかった直後のぷるぷるする変形の大きさ。0で揺れなし。',
  flexDurationMs:'強くぶつかった後に揺れが続く最長時間。1000msで1秒です。',
  flexDamping:'揺れが弱まる速さ。大きいほど早く落ち着きます。',
  shrinkDurationMs:'元の大きさから最小になるまでの時間。短いほど速く縮みます。',
  expandDurationMs:'最小の状態から破裂するまでの時間。短いほど勢いよく膨らみます。',
  shrinkScale:'縮み切ったときの直径。0%で一点に、100%で縮みません。',
  expandScale:'割れる直前の直径。150%なら元より50%大きくなります。'
};
const burstGroups=[['破裂のタイミング',[
  ['shrinkDurationMs','収縮時間',10,800,10],
  ['expandDurationMs','膨張時間',10,800,10],
  ['shrinkScale','収縮後の大きさ',0,1,.01],
  ['expandScale','膨張後の大きさ',1,1.8,.01]
]]];
function fields() {
  $('lighting').hidden=mode!==3;
  $('looks').hidden=mode!==1;
  $('size').hidden=mode!==0;
  $('fields').replaceChildren();
  $('help').textContent=size ? '対象のサイズだけ変更します。2個の場面は選択サイズで揃えます。' : 'サイズで異なる値は小さい順に並べます。動かすと全サイズに同じ値を適用します。';
  if(mode===1) {
    $('help').textContent='色の重なりや光沢を選べます。A は通常版の質感、B は選択した質感です。';
    return;
  }
  if(mode===2) $('help').textContent='全サイズ共通です。スライダーを離すと自動再生します。1000msで1秒。0.25倍速でも確認できます。';
  if(mode===3) $('help').textContent='「色・質感」と組み合わせて試せます。'+(reduceMotion.matches?'端末の設定に合わせ、動きは停止中です。':'');
  for(const [heading,entries] of mode===3 ? lightGroups : mode===2 ? burstGroups : groups) {
    const title=document.createElement('h3');
    title.textContent=heading;
    $('fields').append(title);
    for(const [key,name,min,max,step] of entries) {
      const keys=mode===3 ? ["gloss"] : mode===2 ? ["burst"] : key in initial.rebound ? ['rebound'] : size ? [sizes[size-1]] : sizes;
      const values=keys.map(k=>draft[k][key]);
      const label=document.createElement('label'), out=document.createElement('output');
      label.htmlFor=key;
      label.append(name,out);
      const input=document.createElement('input');
      const format=n=>mode===2 ? (key.endsWith('Ms') ? n+' ms' : Math.round(n*100)+'%') : n.toFixed(String(step).split('.')[1]?.length || 0);
      Object.assign(input,{id:key,type:'range',min,max,step,value:values[Math.floor(values.length/2)]});
      out.textContent=[...new Set(values)].sort((a,b)=>a-b).map(format).join(' / ');
      input.oninput=()=>{
        for(const k of keys) draft[k][key]=input.valueAsNumber;
        out.textContent=format(input.valueAsNumber);
        compare=1;
        buttons('compare',compare);
        popping=null; apply();
        status('');
        persist();
      };
      const hint=document.createElement('small');
      hint.id=key+'-hint'; hint.textContent=descriptions[key];
      input.setAttribute('aria-describedby',hint.id);
      if(mode===2) input.onchange=startPop;
      $('fields').append(label,hint,input);
    }
  }
}
function listPresets() {
  const list=$('presets');
  list.replaceChildren(...presets.map((p,i)=>new Option(p.name,i)));
  if (!presets.length) list.add(new Option('保存なし'));
  list.disabled=$('load').disabled=$('delete').disabled=!presets.length;
}
function replaceDraft(value) {
  draft=structuredClone(value);
  compare=1;
  buttons('compare',compare);
  fields(); apply(); replay(); if(mode===2) startPop(); persist();
}
$('reset').onclick=()=>{
  if(confirm('全サイズの調整値を初期値に戻しますか？ 保存したプリセットは残ります。')) replaceDraft(initial);
};
$('save').onclick=()=>{
  const name=prompt('プリセット名','設定 '+(presets.length+1))?.trim();
  if(!name) return;
  presets.unshift({name,data:structuredClone(draft)});
  listPresets(); status('B の設定を保存しました'); persist();
};
$('load').onclick=()=>replaceDraft(presets[$('presets').selectedIndex].data);
$('delete').onclick=()=>{
  const index=$('presets').selectedIndex;
  if(confirm('「'+presets[index].name+'」を削除しますか？')) {
    presets.splice(index,1); listPresets(); persist();
  }
};
$('copy').onclick=async()=>{
  const text=JSON.stringify({version:3,...draft},null,2);
  try { await navigator.clipboard.writeText(text); status('B の設定をコピーしました'); }
  catch {
    const area=document.querySelector('textarea');
    area.hidden=false; area.value=text; area.select(); status('選択された設定をコピーしてください');
  }
};

let width,height,box,balls=[],held=null;
const colors=['#ef6773','#edac48','#578fcd'];
const rgbColors=colors.map(color=>color.slice(1).match(/../g).map(hex=>parseInt(hex,16)));
function replay() {
  popping=null;
  held=null;
  const bottle=scene===2;
  const sx=bottle ? width/100 : 1, sy=bottle ? height/100 : 1;
  const unit=1/Math.min(sx,sy),rx=1/(sx*unit),ry=1/(sy*unit);
  box={sx,sy,rx,ry,unit,tolerance:.65*unit,bottle,inset:.4*unit,
    left:bottle?5+.4/sx:0,right:bottle?95-.4/sx:width,
    top:bottle?16:0,bottom:bottle?96-.4/sy:height};
  const cols=scene===0 ? 2 : bottle ? 3 : Math.max(3,Math.round(Math.sqrt(12*width/height)));
  const rows=scene===0 ? 1 : bottle ? 2 : Math.max(2,Math.round(12/cols));
  const cellW=width*(bottle ? .89 : 1)/cols,cellH=height*(bottle ? .65 : 1)/rows;
  const radius=Math.min(cellW,cellH)*(scene===0 ? .39 : .51);
  balls=Array.from({length:cols*rows},(_,i)=>{
    const kind=scene===0 ? (size ? size-1 : i*2) : i%3;
    const b={kind,id:i+1,col:rgbColors[kind],x:((i%cols+.5)*cellW+(bottle ? .055*width : 0))/sx,
      y:((Math.floor(i/cols)+.5)*cellH+(bottle ? .30*height : 0))/sy,
      r:radius*[1,.76,.53][kind]*unit,shape:Array(48).fill(1)};
    const m=bubblePhysics.start(b);
    m.size=1-kind/2;
    m.initialRadius=b.r;
    m.x=i%2?-1:1; m.y=0; m.next=180;
    return b;
  });
  step(1);
  for(const b of balls) {
    const duration=scene===0?52:28;
    const speed=scene===0?cellW*.044:cellW*.037;
    b.motion.recoil={x:speed*b.motion.x*unit,y:0,duration,remaining:duration};
  }
}
function step(dt) {
  box.fixed=held?.b;
  box.dragging=!!held;
  for(const b of balls) {
    b.tuning=(compare?draft:initial)[sizes[b.kind]];
    if(b!==held?.b) bubblePhysics.drift(b,dt,b.tuning.speed,box.unit,box.rx,box.ry);
  }
  if (held) bubblePhysics.drag(balls,box,dt,{b:held.b,x:held.x/box.sx,y:held.y/box.sy});
  else bubblePhysics.solve(balls,box,dt,false);
}
const glass=new Path2D('M30 14 C30 23 5 23 5 34 V88 Q5 96 15 96 H85 Q95 96 95 88 V34 C95 23 70 23 70 14 Z');

const looks=[
  ['original','通常版'],['matte','マット'],['glass','クリア'],
  ['jelly','ゼリー'],['pearl','パール'],['rainbow','虹色'],
  ['pastel','ミルキー'],['ink','水彩'],['neon','ネオン']
];
const c=ctx,T=2*Math.PI,dirs=bubblePhysics.dirs;
const css=col=>'rgb('+col.join(',')+')';
const preferences={dark:false,colorMode:'multi'};
const reduceMotion=matchMedia('(prefers-reduced-motion:reduce)');
let activeSceneTime=0,popping=null;
// Keep the isolated preview in sync with app.js without loading task storage.
const BURST_CONFIG = {
  ...initial.burst,
  particleSizeMultiplier: 1.3, // 飛び散る気泡の半径の倍率（全体を大きくするならここ）
  particleCount: 70, // 気泡の数
  particleLeadMin: 12, // 膜の外側へ飛ぶ最短距離（px）
  particleLeadMax: 58, // 膜の外側へ飛ぶ最長距離（px）
  particleRadiusMin: .5, // 倍率をかける前の最小半径（px）
  particleRadiusMax: 2.5, // 倍率をかける前の最大半径（px）
  rippleSegmentsMin: 9,
  rippleSegmentsMax: 12,
  afterglowDurationMs: 1300, // 破裂後の余韻（ミリ秒）
  preserveBurstShape: true, // trueで完了時の凹みを維持
};
function popScale(age) {
  const {shrinkDurationMs,expandDurationMs,shrinkScale,expandScale}=BURST_CONFIG;
  if (age<shrinkDurationMs) {
    const t=age/shrinkDurationMs;
    return 1-(1-shrinkScale)*t*t;
  }
  const t=Math.min(1,(age-shrinkDurationMs)/expandDurationMs);
  return shrinkScale+(expandScale-shrinkScale)*t*(2-t);
}

function burstPoint(b,t,r) {
  if (!b.shape) return [r*Math.cos(T*t),r*Math.sin(T*t)];
  const u=t*48+.5, i=Math.floor(u), f=u-i;
  const k=i%48, prev=(k+47)%48, next=(k+1)%48;
  const a=.5*(1-f)**2, d=.5*f*f;
  const left=a*b.shape[prev], mid=(1-a-d)*b.shape[k], right=d*b.shape[next];
  return [0,1].map(axis=>r*(left*dirs[prev][axis]+mid*dirs[k][axis]+right*dirs[next][axis]));
}

const filmSteps=16, filmSamples=64;
const filmTaper=Array.from({length:filmSteps+1},(_,i)=>
  i===filmSteps ? 0 : Math.sin(Math.PI*i/filmSteps)**.55);

function makeFilm(b,cfg) {
  const count=cfg.rippleSegmentsMin+Math.floor(Math.random()*(cfg.rippleSegmentsMax-cfg.rippleSegmentsMin+1));
  const pieces=Array.from({length:count},()=>({
    length:.35+Math.random()*.75, gap:.12+Math.random()*.42
  }));
  const total=pieces.reduce((sum,p)=>sum+p.length+p.gap,0);
  let start=Math.random();
  // Cache the original contour once. Trim both ends along that contour.
  return pieces.map(({length,gap})=>{
    const points=Array.from({length:filmSamples+1},(_,i)=>
      burstPoint(b,start+length*i/(filmSamples*total),1));
    start+=(length+gap)/total;
    return points;
  });
}

const filmEdge=new Float64Array((filmSteps+1)*2);
function drawFilm(effect,u,scale) {
  const radius=effect.r*scale;
  const lengthScale=1-.48*u;
  const width=2.5*(1-u)+.3;
  c.globalAlpha=(1-u)**1.7;
  for (const points of effect.film) {
    // A single tapered ribbon avoids seams between translucent strokes.
    c.beginPath();
    for (let i=0;i<=filmSteps;i++) {
      const pos=filmSamples*(.5+(i/filmSteps-.5)*lengthScale);
      const k=Math.min(filmSamples-1,Math.floor(pos)), f=pos-k;
      const a=points[k], b=points[k+1];
      const dx=b[0]-a[0], dy=b[1]-a[1];
      const x=(a[0]+f*dx)*radius, y=(a[1]+f*dy)*radius;
      const half=.5*width*filmTaper[i]/(Math.hypot(dx,dy)||1);
      if (!i) c.moveTo(x,y);
      else c.lineTo(x+dy*half,y-dx*half);
      filmEdge[2*i]=x-dy*half;
      filmEdge[2*i+1]=y+dx*half;
    }
    for (let i=filmSteps-1;i>=0;i--) c.lineTo(filmEdge[2*i],filmEdge[2*i+1]);
    c.closePath();
    const gradient=c.createLinearGradient(filmEdge[0],filmEdge[1],filmEdge[2*filmSteps],filmEdge[2*filmSteps+1]);
    for (let i=0;i<=filmSteps;i++) gradient.addColorStop(i/filmSteps,effect.stops[i]);
    c.fillStyle=gradient;
    c.fill();
  }
}

function makeAfterglow(b) {
  const cfg=BURST_CONFIG, r=b.r*cfg.expandScale;
  const particles=[], film=makeFilm(b,cfg);
  const rgb=b.col.map(Math.round).join(',');
  const stops=filmTaper.map(alpha=>'rgba('+rgb+','+alpha+')');
  for (let i=0;i<cfg.particleCount;i++) {
    const t=(i+Math.random())/cfg.particleCount;
    const [x,y]=burstPoint(b,t,r);
    const distance=cfg.particleLeadMin+Math.random()*(cfg.particleLeadMax-cfg.particleLeadMin);
    const lead=distance/(Math.hypot(x,y)||1);
    const radius=cfg.particleRadiusMin+Math.random()*(cfg.particleRadiusMax-cfg.particleRadiusMin);
    particles.push({x,y,dx:x*lead,dy:y*lead,
      radius:radius*cfg.particleSizeMultiplier});
  }
  return {x:b.x,y:b.y,r,color:css(b.col),film,stops,particles};
}

function drawAfterglow(effect,t) {
  const seconds=t*BURST_CONFIG.afterglowDurationMs/1000;
  const scale=1+.82*(1-Math.exp(-3.7*seconds));
  const travel=1-(1-t)**5, fade=(1-t)**1.6;
  c.save();
  c.translate(effect.x,effect.y);
  drawFilm(effect,t,scale);
  c.fillStyle=effect.color;
  // One canvas fill for all droplets.
  c.globalAlpha=.78*fade;
  c.beginPath();
  for (const p of effect.particles) {
    const x=p.x*scale+p.dx*travel, y=p.y*scale+p.dy*travel, r=p.radius*(1-.65*t);
    c.moveTo(x+r,y);
    c.arc(x,y,r,0,T);
  }
  c.fill();
  c.restore();
}

function path(x,y,r,shape) {
  if (!shape) {
    c.beginPath();
    c.arc(x,y,r,0,T);
    return;
  }
  // Reuse adjacent control points rather than allocating 48 pairs per draw.
  let radius=r*shape[47];
  let px=x+dirs[47][0]*radius, py=y+dirs[47][1]*radius;
  c.beginPath();
  for (let i=0;i<=48;i++) {
    const k=i%48;
    radius=r*shape[k];
    const nx=x+dirs[k][0]*radius, ny=y+dirs[k][1]*radius;
    if (!i) c.moveTo((px+nx)/2,(py+ny)/2);
    else c.quadraticCurveTo(px,py,(px+nx)/2,(py+ny)/2);
    px=nx; py=ny;
  }
  c.closePath();
}
const glow = c.createRadialGradient(0,0,0,0,0,1);
glow.addColorStop(0, '#fff');
glow.addColorStop(.42, 'rgba(255,255,255,.69)');
glow.addColorStop(1, 'rgba(255,255,255,0)');

function reflection(x,y,width,height,angle,opacity) {
  c.save();
  c.translate(x,y);
  c.rotate(angle);
  const {spotSize,brightness}=gloss();
  c.scale(width*spotSize,height*spotSize);
  c.globalAlpha *= Math.min(1,opacity*brightness);
  c.fillStyle = glow;
  c.fillRect(-1,-1,2,2);
  c.restore();
}

function lightPhase(id) {
  const phase = activeSceneTime*T/(8500+(id*997)%6300) + id*2.4;
  if(reduceMotion.matches || ['still','off'].includes(gloss().effect)) return {phase:0,sway:0,shine:0};
  return {phase,sway:Math.sin(phase),shine:Math.cos(phase)};
}


function originalFilm(x,y,r,rgb,b) {
  const alpha=1;
  const m=b.motion;
  const compression=m?.soft ? Math.max(0,Math.min(1,1-(m.left+m.right+m.top+m.bottom)/4)) : 0;
  const filmRadius = r*(1-.85*compression);
  // Leave the label area clear and concentrate the task color in the film.
  const film = c.createRadialGradient(x+.12*filmRadius,y-.04*filmRadius,0,x,y,filmRadius);
  film.addColorStop(0, 'rgba('+rgb+',.035)');
  film.addColorStop(.43, 'rgba('+rgb+',.085)');
  film.addColorStop(.75, 'rgba('+rgb+',.24)');
  film.addColorStop(.94, 'rgba('+rgb+',.41)');
  film.addColorStop(1, 'rgba('+rgb+',.49)');
  c.globalAlpha = b.edit ? alpha * .77 : alpha;
  c.fillStyle = film;
  c.fill();
  c.clip();
  if (compression>0) {
    c.fillStyle = 'rgba('+rgb+','+(.16*compression)+')';
    c.fill();
  }
  if (r >= 12) {
    const {sway,shine} = lightPhase(b.id);
    const shift = .18*r*sway;
    const single = !b.edit && preferences.colorMode === 'single';
    const sheen = c.createLinearGradient(x-shift,y-r,x+shift,y+r);
    sheen.addColorStop(0, single ? 'rgba(255,255,255,.22)' : 'rgba(255,221,166,.38)');
    sheen.addColorStop(.44, 'rgba(255,255,255,.05)');
    sheen.addColorStop(1, single ? 'rgba('+rgb+',.26)' : 'rgba(214,131,205,.26)');
    if (preferences.dark) c.globalAlpha *= .52;
    c.fillStyle = sheen;
    c.fill();
  }
}

// The caller clips the reflections to the current deformed contour.
function drawGloss(x,y,r,id) {
  const {effect}=gloss();
  if(effect==='off' || r<3) return;
  const {phase,sway,shine}=lightPhase(id);
  c.save();
  c.translate(x,y);
  c.scale(r,r);
  if(effect==='orbit') c.rotate(phase);
  if(effect==='pulse') c.globalAlpha*=.56+.44*shine;
  if(effect==='sweep') {
    c.rotate(.42);
    reflection(1.6*sway,0,.27,1.7,0,.92);
    reflection(1.6*sway-.3,0,.06,1.4,0,.56);
  } else {
    reflection(.12,.02,.68,.63,0,.57);
    c.rotate(.15*sway);
    reflection(.42,-.55,.39+.04*shine,.24+.025*sway,.64,.79+.12*shine);
    reflection(.65,-.36,.14,.085,1.05,.44+.13*sway);
    reflection(-.32,.72,.52,.18+.02*shine,.42,.62-.11*shine);
  }
  c.restore();
}
function paint(context,x,y,r,b,look,showLabel=true) {
  if(r<.1) return;
  const color=colors[b.kind];
  context.save();
  if(context===ctx) path(x,y,r,b.shape);
  else { context.beginPath();context.arc(x,y,r,0,T); }
  if(look==='original' && context===ctx) {
    originalFilm(x,y,r,b.col.join(','),b);
  } else {
    const gradient=context.createRadialGradient(x-r*.24,y-r*.32,0,x,y,r);
    const stops={
      original:['#ffffff99',color+'23',color+'80'],
      glass:['#ffffff10',color+'08',color+'24',color+'ad'],
      jelly:['#ffffffdb',color+'8a',color+'d9',color+'80'],
      pearl:['#ffffff','#ffe1ed',color+'72','#c6c9ed','#ffffff'],
      rainbow:['#ffffff55','#c6ffee85','#bae0ff9c','#ffb6dcaa','#ffe3a8dc'],
      pastel:['#ffffff',color+'55',color+'82'],
      ink:[color+'85',color+'47',color+'25',color+'75'],
      neon:['#ffffff25',color+'20',color+'66',color]
    }[look];
    if(stops) stops.forEach((v,i)=>gradient.addColorStop(i/(stops.length-1),v));
    context.fillStyle=stops ? gradient : color+'68';
    if(look==='neon'){ context.shadowBlur=r*.22;context.shadowColor=color; }
    context.fill(); context.shadowBlur=0;
    context.lineWidth=look==='neon'?2:1;
    context.strokeStyle=color+(look==='matte'?'33':'99');context.stroke();context.clip();
    if(context!==ctx && ['original','glass','jelly','pearl','rainbow'].includes(look)) {
      context.fillStyle='#ffffffbb';context.beginPath();
      context.ellipse(x+r*.4,y-r*.55,r*.25,r*.1,.58,0,T);context.fill();
    }
  }
  if(context===ctx) drawGloss(x,y,r,b.id);
  context.restore();
  if(!showLabel) return;
  context.textAlign='center';context.textBaseline='middle';context.fillStyle='#233649';
  context.font='600 '+Math.min(19,r*.48)+'px system-ui';
  context.fillText('大中小'[b.kind],x,y);
}
for(const [key,title] of looks) {
  const button=document.createElement('button'),icon=document.createElement('canvas');
  icon.width=icon.height=108;
  icon.style.width='54px';icon.style.margin='auto';
  paint(icon.getContext('2d'),54,54,43,{kind:0},key,false);
  button.append(icon,title);$('looks').append(button);
}
function startPop() {
  held=null;
  const kind=size ? size-1 : 0;
  const b={x:width/2,y:height/2,r:Math.min(width,height)*.24,kind,id:kind+1,col:rgbColors[kind]};
  Object.assign(BURST_CONFIG,(compare?draft:initial).burst);
  popping={b,age:0};
}
function drawPop() {
  const {age,b}=popping;
  const {shrinkDurationMs,expandDurationMs,afterglowDurationMs}=BURST_CONFIG;
  const elapsed=age-shrinkDurationMs-expandDurationMs;
  if(elapsed<0) {
    const scale=popScale(age);
    if(scale>0) {
      ctx.save();ctx.translate(b.x,b.y);ctx.scale(scale,scale);
      paint(ctx,0,0,b.r,b,(compare?draft:initial).look,age<shrinkDurationMs);
      ctx.restore();
    }
  } else {
    popping.effect ??= makeAfterglow(b);
    drawAfterglow(popping.effect,Math.min(1,elapsed/afterglowDurationMs));
    if(elapsed>=afterglowDurationMs) popping=null;
  }
}

function draw() {
  ctx.clearRect(0,0,width,height);
  if(popping) return drawPop();
  if(solo()) {
    const kind=size ? size-1 : 0;
    return paint(ctx,width/2,height/2,Math.min(width,height)*.41,
      {id:1,kind,col:rgbColors[kind]},(compare?draft:initial).look,false);
  }
  if(box.bottle) {
    ctx.save(); ctx.scale(box.sx,box.sy);
    ctx.strokeStyle='#829aad'; ctx.lineWidth=.65*box.unit;
    ctx.fillStyle='#d4e6f755'; ctx.fill(glass); ctx.stroke(glass);
    ctx.fillStyle='#b5c9d9';ctx.fillRect(23,5,54,11);ctx.restore();
  }
  for(const b of balls) {
    const x=b.x*box.sx,y=b.y*box.sy,r=b.r/box.unit;
    paint(ctx,x,y,r,b,(compare?draft:initial).look);
  }
};
canvas.onpointerdown=e=>{
  if(solo() || popping || held || e.button!==0) return;
  for(const b of balls) {
    if(Math.hypot(e.offsetX-b.x*box.sx,e.offsetY-b.y*box.sy)>b.r/box.unit+4) continue;
    held={b,id:e.pointerId,x:e.offsetX,y:e.offsetY};
    canvas.setPointerCapture(e.pointerId); break;
  }
};
canvas.onpointermove=e=>{
  if(held?.id===e.pointerId) { held.x=e.offsetX;held.y=e.offsetY; }
};
canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
  if(held?.id===e.pointerId) held=null;
};
bind('mode',mode,i=>{mode=i;fields();if(mode===2) startPop();else popping=null;});
bind('looks',looks.findIndex(([key])=>key===draft.look),i=>{
  draft.look=looks[i][0];compare=1;buttons('compare',1);popping=null;apply();persist();
});
$('pop').onclick=startPop;
bind('effects',effects.indexOf(draft.gloss.effect),i=>{
  draft.gloss.effect=effects[i]; compare=1; buttons('compare',1);
  popping=null; apply(); persist();
});
$('solo').onchange=()=>{popping=null;held=null;};
function collisionTest() {
  if(mode===3) $('solo').checked=false;
  replay();
}
bind('scene',scene,i=>{scene=i;collisionTest();});
bind('compare',compare,i=>{compare=i;apply();if(mode===2) startPop();else replay();});
bind('size',size,i=>{size=i;fields();if(!scene) replay();});
$('replay').onclick=collisionTest;
fields();listPresets();apply();
new ResizeObserver(()=>{
  width=canvas.clientWidth;height=canvas.clientHeight;
  const ratio=Math.min(devicePixelRatio,2);
  canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);
  ctx.setTransform(ratio,0,0,ratio,0,0);
  replay();
}).observe(canvas);
let last=0;
function frame(now) {
  if(box) {
    const dt=Math.min(2,Math.max(.01,(now-last)/16.7))*Number($('speed').value);
    activeSceneTime+=dt*16.7*gloss().lightSpeed;
    if(popping) popping.age+=dt*16.7;
    else if(!solo()) step(dt);
    draw();
  }
  last=now;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
})();
