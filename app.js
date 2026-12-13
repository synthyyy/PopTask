'use strict';const $=id=>document.getElementById(id),root=$('root'),cv=document.querySelector('canvas'),c=cv.getContext('2d'),T=Math.PI*2,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));const undoIcon='<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5 3 11l6 6M3 11h11c8 0 8 9 1 9"/></svg>',gripIcon='<svg width="22" height="24" viewBox="0 0 22 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6H18M4 12H18M4 18H18"/></svg>',trashIcon='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/></svg>';
const palette=[[239,103,115],[246,157,103],[239,195,112],[182,202,135],[119,195,180],[116,174,214],[151,166,209],[177,188,205]];function color(i,n){let x=i/Math.max(1,n-1)*7,j=Math.min(6,Math.floor(x)),f=x-j;return palette[j].map((v,k)=>v+(palette[j+1][k]-v)*f)}const css=a=>'rgb('+a.map(Math.round).join(',')+')';const STORAGE_KEY = 'poptask.state.v1';

for (const type of ['selectstart', 'contextmenu']) {
  document.addEventListener(type, event => {
    if (!event.target.closest('input')) event.preventDefault();
  });
}
for (const type of ['gesturestart', 'gesturechange']) {
  document.addEventListener(type, event => event.preventDefault(), { passive: false });
}

let lastTouchEnd;
document.addEventListener('touchend', event => {
  if (event.touches.length || event.changedTouches.length !== 1) return;
  const { clientX: x, clientY: y } = event.changedTouches[0];
  const now = event.timeStamp;
  if (lastTouchEnd && now - lastTouchEnd.time < 320 &&
      Math.hypot(x - lastTouchEnd.x, y - lastTouchEnd.y) < 28) {
    event.preventDefault();
    lastTouchEnd = undefined;
    return;
  }
  lastTouchEnd = { x, y, time: now };
}, { passive: false });
const DEFAULT_GENERATION_MINUTE = 0;

function dateKey(minute, now = new Date()) {
  const day = new Date(now);
  const cutoff = new Date(now);
  cutoff.setHours(0, minute, 0, 0);
  if (now < cutoff) day.setDate(day.getDate() - 1);
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()]
    .map(value => String(value).padStart(2, '0')).join('-');
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (error) {
    console.error('PopTask could not read saved state', error);
  }
  const names = ['資料作成', '英語学習', '買い物', '筋トレ', 'メール返信', '洗濯', '読書', '掃除'];
  return {
    records: names.map((name, id) => ({ name, id, status: 'active', auto: [1, 3, 6].includes(id) })),
    uid: names.length,
    generationMinute: DEFAULT_GENERATION_MINUTE,
    lastDate: dateKey(DEFAULT_GENERATION_MINUTE),
    history: [],
  };
}

let { records, uid, generationMinute = DEFAULT_GENERATION_MINUTE, lastDate, history = [] } = loadState();
let inside=false,tab=false,gesture=null,held=null,zoom=0,w=320,h=460,balls=[],notes=[],pops=[],bits=[],waves=[],last=0;
function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ records, uid, generationMinute, lastDate, history }));
  } catch (error) {
    console.error('PopTask could not save state', error);
  }
}

function save() {
  history.push(structuredClone(records));
  if (history.length > 100) history.shift();
}

function change(record, status) {
  save();
  const finishing = record.status === 'active' && status === 'done' &&
    !records.some(task => task !== record && task.status === 'active');
  record.status = status;
  sync();
  if (finishing && !tab) celebrate();
}

let celebrationTimeout;
function clearCelebration() {
  clearTimeout(celebrationTimeout);
  $('celebration').replaceChildren();
}

function celebrate() {
  clearCelebration();
  const overlay = $('celebration');
  const message = document.createElement('div');
  message.className = 'celebration-message';
  message.textContent = 'Congratulations!';
  overlay.append(message);

  // Keep lanes across the screen while varying the position and timing within each lane.
  for (let index = 0; index < 24; index++) {
    const lane = index % 12;
    const row = Math.floor(index / 12);
    const bubble = document.createElement('i');
    bubble.className = 'celebration-bubble';
    bubble.setAttribute('aria-hidden', 'true');
    const size = 12 + Math.random() * 40;
    const rgb = palette[index % palette.length].join(',');
    bubble.style.width = size + 'px';
    bubble.style.height = size + 'px';
    bubble.style.left = ((lane + .18 + Math.random() * .64) * 100 / 12) + '%';
    bubble.style.marginLeft = (-size / 2) + 'px';
    bubble.style.animationDelay = (row * .26 + Math.random() * .28) + 's';
    bubble.style.backgroundColor = 'rgba(' + rgb + ',.3)';
    bubble.style.borderColor = 'rgba(' + rgb + ',.52)';
    bubble.style.setProperty('--drift', (Math.random() * 42 - 21) + 'px');
    overlay.append(bubble);
  }
  celebrationTimeout = setTimeout(clearCelebration, 2800);
}

function remove(record) {
  save();
  records = records.filter(task => task.id !== record.id);
  sync();
}

const clearCompleted = $('clear-completed');
clearCompleted.innerHTML = trashIcon;
clearCompleted.onclick = () => {
  if (!records.some(task => task.status === 'done')) return;
  save();
  records = records.filter(task => task.status !== 'done');
  sync();
};

const generationTime = $('generation-time');

function showGenerationTime() {
  const hour = String(Math.floor(generationMinute / 60)).padStart(2, '0');
  const minute = String(generationMinute % 60).padStart(2, '0');
  generationTime.value = hour + ':' + minute;
}

generationTime.addEventListener('change', () => {
  if (!generationTime.value || !generationTime.validity.valid) {
    showGenerationTime();
    return;
  }
  const [hour, minute] = generationTime.value.split(':').map(Number);
  const nextMinute = hour * 60 + minute;
  if (nextMinute === generationMinute) return;

  generationMinute = nextMinute;
  // Apply the new schedule from its next future cutoff without repeating a processed day.
  const elapsedDay = dateKey(generationMinute);
  if (elapsedDay > lastDate) lastDate = elapsedDay;
  persist();
});
showGenerationTime();

function checkGeneration() {
  const today = dateKey(generationMinute);
  if (today <= lastDate || gesture || held || !$('modal').hidden) return false;

  const completed = records.filter(task => task.status === 'done');
  if (completed.length) {
    save();
    const recurring = completed.filter(task => task.auto);
    records = records.filter(task => task.status !== 'done');
    for (const task of recurring) {
      task.status = 'active';
      records.push(task);
    }
  }
  lastDate = today;
  sync();
  return true;
}
function sync(){for(let [arr,status] of [[balls,'active'],[notes,'jar']]){for(let i=arr.length-1;i>=0;i--)if(!records.some(r=>r.id===arr[i].id&&r.status===status))arr.splice(i,1);records.filter(r=>r.status===status).forEach(r=>{if(!arr.some(b=>b.id===r.id))arr.push({id:r.id,name:r.name,x:status==='jar'?50+Math.random()*10:w*(.25+Math.random()*.5),y:status==='jar'?60+Math.random()*10:h*(.2+Math.random()*.6),r:0,font:10,col:null,shape:Array(48).fill(1),fresh:true})});arr.sort((a,b)=>records.findIndex(r=>r.id===a.id)-records.findIndex(r=>r.id===b.id));arr.forEach((b,i)=>{b.target=color(i,arr.length);if(!b.col)b.col=b.target.slice()})}if(balls.length||!records.some(task=>task.status==="done"))clearCelebration();render();persist()}
function render(){let done=records.filter(r=>r.status==='done').length,total=done+balls.length;$('count').textContent=done+'/'+total;$('bar').style.width=100*done/Math.max(1,total)+'%';$('jarcount').textContent=notes.length;$('donehead').hidden=!done;$('undo').disabled=!history.length;$('reset').disabled=!done;for(let status of ['active','jar','done']){let el=$(status);el.replaceChildren();let arr=records.filter(r=>r.status===status);arr.forEach((r,i)=>{let slot=document.createElement('div');slot.className='slot';slot.dataset.id=r.id;let bg=document.createElement('div');bg.className='trash';bg.innerHTML=trashIcon;let row=document.createElement('div');row.className='task';let check=document.createElement('button');check.className='check';check.style.borderColor=css(color(i,arr.length));check.setAttribute('aria-label','完了');if(status==='active')check.onclick=()=>change(r,'done');else{check.disabled=true;if(status==='done')check.textContent='✓'}let name=document.createElement(status==='active'?'button':'span');name.className='name';name.textContent=r.name;if(status==='active')name.onclick=()=>change(r,'done');if(status==='done'){name.style.textDecoration='line-through';name.style.opacity='.55'}let sw=document.createElement('button');sw.className='sw'+(r.auto?' on':'');sw.innerHTML='<i></i>';sw.setAttribute('role','switch');sw.setAttribute('aria-checked',r.auto);sw.setAttribute('aria-label','自動生成');sw.onclick=()=>{save();r.auto=!r.auto;sync()};let handle=document.createElement('button');handle.className='handle';handle.innerHTML=status==='done'?undoIcon:gripIcon;handle.setAttribute('aria-label',status==='done'?'未完了に戻す':'並べ替え');if(status==='done')handle.onclick=()=>change(r,'active');else handle.onpointerdown=e=>begin(e,row,slot,r,true);row.append(check,name,sw,handle);slot.append(bg,row);el.append(slot);row.onpointerdown=e=>{if(e.target.closest('.name'))begin(e,row,slot,r,false)}})}}
function begin(e,row,slot,r,reorder){if(gesture||!e.isPrimary||e.button!==0)return;if(reorder)e.preventDefault();e.stopPropagation();gesture={id:e.pointerId,x:e.clientX,y:e.clientY,row,slot,r,reorder};row.style.transition='none';if(reorder){root.setPointerCapture(e.pointerId);slot.style.zIndex=5;slot.style.boxShadow='0 5px 16px #34465f33'}}root.addEventListener('pointermove',e=>{let g=gesture;if(!g||g.id!==e.pointerId)return;let dx=e.clientX-g.x,dy=e.clientY-g.y;
if (!g.reorder && !g.horizontal) {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
  if (-dx <= Math.abs(dy)) {
    finish(e, true);
    return;
  }
  g.horizontal = true;
  root.setPointerCapture(e.pointerId);
}if(g.reorder)g.slot.style.transform=`translateY(${dy}px)`;else g.row.style.transform=`translateX(${Math.min(0,dx)}px)`},{passive:false});function finish(e,cancel){let g=gesture;if(!g||g.id!==e.pointerId)return;gesture=null;let dx=e.clientX-g.x,dy=e.clientY-g.y;if(g.reorder){if(!cancel&&Math.abs(dy)>5){let status=e.clientY>$('jar').getBoundingClientRect().top-12?'jar':'active',others=[...$(status).children].filter(a=>a!==g.slot),before=others.find(a=>{let z=a.getBoundingClientRect();return e.clientY<z.top+z.height/2});save();records=records.filter(a=>a.id!==g.r.id);g.r.status=status;let idx=before?records.findIndex(a=>a.id===Number(before.dataset.id)):-1;if(idx<0){let end=records.reduce((v,a,i)=>a.status===status?i:v,-1);idx=end<0?records.length:end+1}records.splice(idx,0,g.r)}sync()}else if(!cancel&&g.horizontal&&dx<=-60&&-dx>Math.abs(dy)){remove(g.r)}else{g.row.style.transition='transform .18s';g.row.style.transform='translateX(0)'}}root.addEventListener('pointerup',e=>finish(e,false));root.addEventListener('pointercancel',e=>finish(e,true));root.addEventListener('lostpointercapture',e=>{if(e.target===root)finish(e,true)});
function open(v){inside=v;held=null;$('back').hidden=!v;$('input').placeholder=v?'Add a reminder':'Add a task'}function switchTab(v){if(gesture)return;tab=v;if(v)clearCelebration();open(false);$('stage').hidden=v;$('list').hidden=!v;$('bubble').classList.toggle('selected',!v);$('listtab').classList.toggle('selected',v);resize()}$('bubble').onclick=()=>switchTab(false);$('listtab').onclick=()=>switchTab(true);$('back').onclick=()=>open(false);$('undo').innerHTML=undoIcon;$('undo').onclick=()=>{if(!history.length)return;let s=history.pop();records=s;held=null;pops=[];bits=[];waves=[];sync()};$('reset').onclick=()=>{$('modal').hidden=false;held=null};$('cancel').onclick=()=>{$('modal').hidden=true};$('confirm').onclick=()=>{save();records.forEach(r=>{if(r.status==='done')r.status='active'});$('modal').hidden=true;sync()};function add(){let name=$('input').value.trim();if(!name)return;save();records.unshift({name,id:uid++,status:inside?'jar':'active',auto:false});$('input').value='';sync()}$('add').onclick=add;$('input').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)add()};window.addEventListener('pageshow', checkGeneration);
window.addEventListener('focus', checkGeneration);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkGeneration();
});
setInterval(() => {
  if (!document.hidden) checkGeneration();
}, 1000);
function resize(){let z=cv.getBoundingClientRect();if(!z.width)return;w=z.width;h=z.height;let d=Math.min(2,devicePixelRatio||1);cv.width=w*d;cv.height=h*d;c.setTransform(d,0,0,d,0,0)}new ResizeObserver(resize).observe(cv);function geo(){return{x:(w-45)*(1-zoom)+6*zoom,y:(h-73)*(1-zoom)+6*zoom,sx:(42*(1-zoom)+(w-12)*zoom)/100,sy:(70*(1-zoom)+(h-12)*zoom)/100}}function screen(b,note){let g=geo();return note?{x:g.x+b.x*g.sx,y:g.y+b.y*g.sy,r:b.r*Math.min(g.sx,g.sy)}:b}const dirs=Array.from({length:48},(_,i)=>[Math.cos(i*T/48),Math.sin(i*T/48)]);function path(x,y,r,shape){let p=dirs.map(([u,v],i)=>[x+u*r*(shape?.[i]||1),y+v*r*(shape?.[i]||1)]);c.beginPath();c.moveTo((p[47][0]+p[0][0])/2,(p[47][1]+p[0][1])/2);for(let i=0;i<48;i++){let a=p[i],b=p[(i+1)%48];c.quadraticCurveTo(a[0],a[1],(a[0]+b[0])/2,(a[1]+b[1])/2)}c.closePath()}function draw(b,note=false,alpha=1,text=true){let p=screen(b,note);if(p.r<.3)return;c.save();path(p.x,p.y,p.r,b.shape);c.fillStyle=css(b.col);c.globalAlpha=.3*alpha;c.fill();c.strokeStyle=css(b.col);c.globalAlpha=.29*alpha;c.lineWidth=.8;c.stroke();if(text){c.globalAlpha=alpha;c.fillStyle='#34465f';c.textAlign='center';c.textBaseline='middle';c.font=`500 ${b.font}px system-ui`;let lines=b.name.match(/.{1,6}/gu)||[''];lines=lines.slice(0,3);lines.forEach((s,i)=>c.fillText(s,p.x,p.y+(i-(lines.length-1)/2)*b.font*1.25,Math.max(1,p.r*1.65)))}c.restore()}
function extent(b,ux,uy){return b.r*Math.max(...dirs.map(([x,y],i)=>b.shape[i]*(x*ux+y*uy)))}function layout(arr,t,dt,note){if(!arr.length)return;let g=geo(),scale=Math.min(g.sx,g.sy),rx=note?scale/g.sx:1,ry=note?scale/g.sy:1,weights=arr.map((_,i)=>1-.48*i/Math.max(1,arr.length-1)),sum=weights.reduce((s,v)=>s+v*v,0),base=note?Math.min(22,Math.sqrt(84*58*.43/(Math.PI*sum))):Math.min(w*.33,h*.29,Math.sqrt(Math.max(1,w*h-6500)*.46/(Math.PI*sum)));arr.forEach((b,i)=>{let target=base*weights[i];b.r+=(target-b.r)*(1-Math.exp(-(b.fresh?.09:.016)*dt));if(Math.abs(target-b.r)<.2)b.fresh=false;b.col=b.col.map((v,k)=>v+(b.target[k]-v)*Math.min(1,.035*dt));let font=clamp(b.r*(note?(w-12)/100:1)*1.2/Math.max(4,Math.min(6,[...b.name].length)),7,16);b.font+=(font-b.font)*.018*dt;let phase=t*.00015+b.id*2.4;for(let k=0;k<48;k++){let a=k*T/48,v=1+(.055+.018*Math.sin(phase))*Math.cos(2*a+b.id*2.4+.24*Math.sin(phase*.7))+.018*Math.sin(3*a+b.id*2.4+t*.000105);b.shape[k]+=(v-b.shape[k])*Math.min(1,.023*dt)}if(held?.b===b){if(held.drag){b.x=note?(held.x-g.x)/g.sx:held.x;b.y=note?(held.y-g.y)/g.sy:held.y}return}b.x+=((note?50:w/2)-b.x)*.004*dt+Math.sin(t*.00065+b.id*2)*.05*dt;b.y+=((note?65:h*.44)-b.y)*.004*dt+Math.cos(t*.0008+b.id)*.05*dt});for(let k=0;k<24;k++){for(let i=0;i<arr.length;i++)for(let j=i+1;j<arr.length;j++){let a=arr[i],b=arr[j],dx=(b.x-a.x)/rx,dy=(b.y-a.y)/ry,d=Math.hypot(dx,dy);if(d<.0001){dx=.01;dy=0;d=.01}if(d>(a.r+b.r)*1.13+2)continue;let ux=dx/d,uy=dy/d,m=extent(a,ux,uy)+extent(b,-ux,-uy)+(note?.3:1.4);if(d<m){let o=m-d,ha=held?.b===a,hb=held?.b===b;a.x-=ux*rx*o*(ha?0:hb?1:.5);a.y-=uy*ry*o*(ha?0:hb?1:.5);b.x+=ux*rx*o*(hb?0:ha?1:.5);b.y+=uy*ry*o*(hb?0:ha?1:.5)}}arr.forEach(b=>{if(held?.b===b&&held.drag)return;let l=extent(b,-1,0)*rx,r=extent(b,1,0)*rx,u=extent(b,0,-1)*ry,d=extent(b,0,1)*ry;if(note){b.x=clamp(b.x,7+l,93-r);b.y=clamp(b.y,35+u,94-d)}else{b.x=clamp(b.x,l+2,w-r-2);b.y=clamp(b.y,u+2,h-d-2);if(b.x+r>w-57&&b.y+d>h-85)b.y=h-85-d-2}})}}
function bottlePath(g){let X=x=>g.x+x*g.sx,Y=y=>g.y+y*g.sy;c.beginPath();c.moveTo(X(30),Y(14));c.bezierCurveTo(X(30),Y(23),X(5),Y(23),X(5),Y(34));c.lineTo(X(5),Y(88));c.quadraticCurveTo(X(5),Y(96),X(15),Y(96));c.lineTo(X(85),Y(96));c.quadraticCurveTo(X(95),Y(96),X(95),Y(88));c.lineTo(X(95),Y(34));c.bezierCurveTo(X(95),Y(23),X(70),Y(23),X(70),Y(14));c.closePath()}function bottleCap(g) {
  return { x: g.x + 23 * g.sx, y: g.y + 5 * g.sy, width: 54 * g.sx, height: 11 * g.sy };
}

function crossesCap(from, to) {
  const cap = bottleCap(geo());
  const bottom = cap.y + cap.height;
  if (to.y > bottom) return false;
  if (to.y >= cap.y && to.x >= cap.x && to.x <= cap.x + cap.width) return true;
  if (from.y <= bottom) return false;
  const fraction = (from.y - bottom) / (from.y - to.y);
  const x = from.x + (to.x - from.x) * fraction;
  return x >= cap.x && x <= cap.x + cap.width;
}

function drawBottleCap(g) {
  const cap = bottleCap(g);
  const age = bottleFlights.at(-1)?.age;
  const lift = age === undefined ? 0 : Math.sin(Math.PI * Math.min(age / 460, 1));
  c.save();
  c.translate(cap.x + cap.width / 2, cap.y + cap.height / 2 - lift * 18);
  c.rotate(lift * -.10);
  c.beginPath();
  c.roundRect(-cap.width / 2, -cap.height / 2, cap.width, cap.height, 4);
  c.fillStyle = '#f7f8fb';
  c.fill();
  c.stroke();
  c.restore();
}

function bottle(){let g=geo();c.save();bottlePath(g);c.fillStyle='#e6f0f522';c.fill();c.save();c.clip();notes.forEach(b=>{if(!(held?.b===b&&held.drag))draw(b,true,1,zoom>.8)});c.restore();bottlePath(g);c.strokeStyle='#8394a5';c.lineWidth=1.5;c.stroke();drawBottleCap(g);if(zoom<.7){c.globalAlpha=1-zoom/.7;c.beginPath();c.arc(g.x+88*g.sx,g.y+7*g.sy,8,0,T);c.fillStyle='#8495a7';c.fill();c.fillStyle='white';c.font='600 9px system-ui';c.textAlign='center';c.textBaseline='middle';c.fillText(notes.length,g.x+88*g.sx,g.y+7*g.sy)}c.restore()}
function pos(e){let z=cv.getBoundingClientRect();return{x:e.clientX-z.left,y:e.clientY-z.top}}function jarHit(p){return p.x>w-54&&p.y>h-80}function pop(b){let r=records.find(r=>r.id===b.id);if(!r)return;pops.push({...b,...screen(b,inside),shape:b.shape.slice(),age:0});held=null;if(inside)remove(r);else change(r,'done')}cv.onpointerdown=e=>{if(held||Math.abs(zoom-Number(inside))>.08)return;let p=pos(e);if(!inside&&jarHit(p)){open(true);return}let b=[...(inside?notes:balls)].reverse().find(b=>{let s=screen(b,inside),dx=p.x-s.x,dy=p.y-s.y,k=((Math.atan2(dy,dx)/T*48)%48+48)%48;return Math.hypot(dx,dy)<s.r*b.shape[Math.floor(k)]});if(!b){waves.push({...p,r:3,age:0});return}held={b,start:performance.now(),sx:p.x,sy:p.y,...p,drag:false,id:e.pointerId};cv.setPointerCapture(e.pointerId)};cv.onpointermove=e=>{if(!held||held.id!==e.pointerId)return;let p=pos(e);if(inside&&crossesCap(held,p))held.reachedCap=true;held.x=p.x;held.y=p.y;if(Math.hypot(p.x-held.sx,p.y-held.sy)>4)held.drag=true};cv.onpointerup=e=>{if(!held||held.id!==e.pointerId)return;let a=held,p=pos(e),dx=p.x-a.sx,dy=p.y-a.sy;held=null;let r=records.find(r=>r.id===a.b.id);if(!r)return;let cap=inside?bottleCap(geo()):null;
if(inside&&dy<=-35&&p.y<=cap.y+cap.height&&p.x>=cap.x&&p.x<=cap.x+cap.width
  &&(a.reachedCap||crossesCap(a,p)))returnFromBottle(r,a.b,p,cap);else if(a.drag||Math.hypot(dx,dy)>4){if(!inside&&jarHit(p))change(r,'jar')}else if(performance.now()-a.start>=100)pop(a.b);else waves.push({...p,r:3,age:0})};cv.onpointercancel=cv.onlostpointercapture=()=>held=null;cv.oncontextmenu=e=>e.preventDefault();
let bottleFlights = [];

function returnFromBottle(record, bubble, point, cap) {
  const source = screen(bubble, true);
  waves.push({ x: point.x, y: cap.y + cap.height / 2, r: 4, age: 240 });
  change(record, 'active');
  bottleFlights.push({
    bubble: {
      ...bubble,
      ...source,
      x: clamp(point.x, cap.x + cap.width * .15, cap.x + cap.width * .85),
      y: cap.y + cap.height,
      r: Math.min(source.r, cap.width * .25),
    },
    age: 0,
  });
}

function drawBottleFlights(ms) {
  bottleFlights = bottleFlights.filter(flight => {
    if (!inside || !balls.some(ball => ball.id === flight.bubble.id)) return false;
    flight.age += ms;
    const progress = Math.min(1, flight.age / 520);
    const rise = (1 - (1 - progress) ** 2) * (100 + flight.bubble.r);
    draw({
      ...flight.bubble,
      y: flight.bubble.y - rise,
      r: flight.bubble.r * (1 - progress * .2),
    }, false, 1 - progress ** 2);
    return progress < 1;
  });
}

function frame(t){requestAnimationFrame(frame);let ms=Math.min(34,Math.max(1,t-last||16.7)),dt=ms/16.7;last=t;if(tab||!$('modal').hidden)return;zoom+=(Number(inside)-zoom)*.13*dt;if(Math.abs(zoom-Number(inside))<.001)zoom=Number(inside);layout(balls,t,dt,false);layout(notes,t,dt,true);c.clearRect(0,0,w,h);if(zoom<1){balls.forEach(b=>{if(!(held?.b===b&&held.drag))draw(b,false,1-zoom)});if(!balls.length&&!pops.length){c.save();c.globalAlpha=1-zoom;c.fillStyle='#89aaa0';c.textAlign='center';c.font='20px system-ui';c.fillText('All clear',w/2,h*.43);c.restore()}}bottle();drawBottleFlights(ms);if(held?.drag)draw(held.b,inside);pops=pops.filter(b=>{b.age+=ms;if(b.age<130){draw({...b,r:b.r*(1+.17*(1-Math.pow(1-b.age/130,2)))});return true}let r=b.r*1.17;waves.push({x:b.x,y:b.y,r,shape:b.shape,age:0});for(let i=0;i<18;i++){let a=(i+Math.random()*.7)*T/18,s=1+Math.random()*2.4,d=r*b.shape[Math.floor(a/T*48)%48];bits.push({x:b.x+Math.cos(a)*d,y:b.y+Math.sin(a)*d,vx:Math.cos(a)*s,vy:Math.sin(a)*s,life:1,size:1.6+Math.random()*2.2,color:css(b.col)})}return false});bits=bits.filter(p=>{p.life-=.048*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vx*=Math.pow(.97,dt);p.vy*=Math.pow(.97,dt);c.globalAlpha=Math.max(0,p.life)*.38;c.fillStyle=p.color;c.beginPath();c.arc(p.x,p.y,p.size*Math.max(.1,p.life),0,T);c.fill();return p.life>0});waves=waves.filter(r=>{r.age+=ms;let p=r.age/1500;if(p>=1)return false;path(r.x,r.y,r.r+p*(r.shape?65:100),r.shape);c.globalAlpha=(r.shape?.43:.38)*(1-p);c.strokeStyle='#91b5d3';c.lineWidth=(r.shape?1.65:1.4)-p*.8;c.stroke();return true});c.globalAlpha=1}resize();
if (!checkGeneration()) sync();
requestAnimationFrame(frame);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(error => {
    console.error('PopTask could not prepare offline access', error);
  });
}