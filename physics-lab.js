'use strict';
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
  rebound: {...REBOUND_CONFIG},
  ...Object.fromEntries(sizes.map((size,i) => [size, {
    ...DRAG_DEFORMATION_CONFIG, compliance:bubblePhysics.compliance[2-i], focus:2, speed:1
  }]))
};
let draft = structuredClone(initial), presets = [];
function status(message) { $('status').textContent=message; }
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved) ({draft,presets}=saved);
} catch { status('端末の保存データを読み込めませんでした'); }
function persist() {
  try { localStorage.setItem(storageKey, JSON.stringify({draft,presets})); }
  catch { status('端末に保存できません。JSONをコピーしてください'); }
}
let scene=0, compare=1, size=0;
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
function apply() {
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
function fields() {
  $('fields').replaceChildren();
  $('help').textContent=size ? '対象のサイズだけ変更します。2個の場面は選択サイズで揃えます。' : '個別に異なる値は範囲で表示します。動かすと全サイズに同じ値を適用します。';
  for(const [heading,entries] of groups) {
    const title=document.createElement('h3');
    title.textContent=heading;
    $('fields').append(title);
    for(const [key,name,min,max,step] of entries) {
      const keys=key in initial.rebound ? ['rebound'] : size ? [sizes[size-1]] : sizes;
      const values=keys.map(k=>draft[k][key]);
      const label=document.createElement('label'), out=document.createElement('output');
      label.htmlFor=key;
      label.append(name,out);
      const input=document.createElement('input');
      const format=n=>n.toFixed(String(step).split('.')[1]?.length || 0);
      Object.assign(input,{id:key,type:'range',min,max,step,value:values[Math.floor(values.length/2)]});
      out.textContent=[...new Set(values)].sort((a,b)=>a-b).map(format).join(' / ');
      input.oninput=()=>{
        for(const k of keys) draft[k][key]=input.valueAsNumber;
        out.textContent=format(input.valueAsNumber);
        compare=1;
        buttons('compare',compare);
        apply();
        status('');
        persist();
      };
      $('fields').append(label,input);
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
  fields(); apply(); replay(); persist();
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
  const text=JSON.stringify({version:1,...draft},null,2);
  try { await navigator.clipboard.writeText(text); status('B の設定をコピーしました'); }
  catch {
    const area=document.querySelector('textarea');
    area.hidden=false; area.value=text; area.select(); status('選択された設定をコピーしてください');
  }
};

let width,height,box,balls=[],held=null;
const colors=['#ef6773','#edac48','#578fcd'];
function replay() {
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
    const b={kind,x:((i%cols+.5)*cellW+(bottle ? .055*width : 0))/sx,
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
    if(b===held?.b) {
      const dx=(held.x-b.x*box.sx)*box.unit,dy=(held.y-b.y*box.sy)*box.unit;
      const gain=Math.min(1,bubblePhysics.dragStep(b,box.unit,dt)/(Math.hypot(dx,dy)||1));
      b.x+=dx*box.rx*gain; b.y+=dy*box.ry*gain;
    } else bubblePhysics.drift(b,dt,b.tuning.speed,box.unit,box.rx,box.ry);
  }
  bubblePhysics.solve(balls,box,dt,false);
}
const glass=new Path2D('M30 14 C30 23 5 23 5 34 V88 Q5 96 15 96 H85 Q95 96 95 88 V34 C95 23 70 23 70 14 Z');
function draw() {
  ctx.clearRect(0,0,width,height);
  if(box.bottle) {
    ctx.save(); ctx.scale(box.sx,box.sy);
    ctx.strokeStyle='#829aad'; ctx.lineWidth=.65*box.unit;
    ctx.fillStyle='#d4e6f755'; ctx.fill(glass); ctx.stroke(glass);
    ctx.fillStyle='#b5c9d9';ctx.fillRect(23,5,54,11);ctx.restore();
  }
  for(const b of balls) {
    const x=b.x*box.sx,y=b.y*box.sy,r=b.r/box.unit;
    const color=colors[b.kind];
    ctx.beginPath();
    bubblePhysics.dirs.forEach(([dx,dy],i)=>{
      const radius=r*b.shape[i];
      ctx.lineTo(x+dx*radius,y+dy*radius);
    });
    ctx.closePath();ctx.fillStyle=color+'4d';ctx.fill();
    ctx.strokeStyle=color;ctx.lineWidth=b===held?.b?2.5:1.3;ctx.stroke();
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#233649';
    ctx.font='600 '+Math.min(19,r*.48)+'px system-ui';
    ctx.fillText('大中小'[b.kind],x,y);
  }
}
canvas.onpointerdown=e=>{
  if(held || e.button!==0) return;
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
bind('scene',scene,i=>{scene=i;replay();});
bind('compare',compare,i=>{compare=i;apply();replay();});
bind('size',size,i=>{size=i;fields();if(!scene) replay();});
$('replay').onclick=replay;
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
    step(Math.min(2,Math.max(.01,(now-last)/16.7))*Number($('speed').value));
    draw();
  }
  last=now;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
})();
