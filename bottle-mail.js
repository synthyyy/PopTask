'use strict';

// Owned items live in the envelope until delivery. Candidate IDs only refer
// to live tasks, so a completed/deleted deadline cannot be recreated by mail.
const mailText=(en,ja)=>isJapanese()?ja:en;
const mailFor=day=>mails.find(mail=>mail.day===day);
const firstMailDay=()=>calendarHistory.shift(dateKey(0),1);
const mailCount=mail=>mail.items.length+mail.ids.length;
let mailMode=false;
const mailButtons=new Map();
const mailEditor=document.getElementById('mail-editor');
const mailSvg=(label='')=>`<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
  <path d="M38 12H62V35C62 44 90 42 90 59V87Q90 96 78 96H22Q10 96 10 87V59C10 42 38 44 38 35Z"
    fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke"/>
  <path d="M32 16H68" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
  <rect class="mail-cork" x="36" y="2" width="28" height="12" rx="3" fill="#c28e5e" stroke="#986444" stroke-width="1.5"/>
</svg>${label?'<span class="mail-label">'+label+'</span>':''}`;

// Pure projection, also used for a sleeping app's badge. No mutation before
// both the history commit and the single localStorage write succeed.
function planDelivery(today,localDay,reset=true) {
  const due=mails.filter(m=>m.day<=today).sort((a,b)=>a.day.localeCompare(b.day));
  const off=new Set(due.filter(m=>!m.repeat).map(m=>m.day));
  const ordered=new Map(), carried=[], repeats=[], rest=[], reminderMoves=new Map();
  const remap=new Map(), used=new Set(), arrived=[];
  let nextId=uid, changed=!!due.length, sourceBottle;
  for (const mail of due) {
    for (const item of mail.items) if (!ordered.get(item.id)) ordered.set(item.id,item);
    for (const id of mail.ids) if (!ordered.has(id)) ordered.set(id,null);
  }
  // A missed ON day still produces a task carried into a later OFF day.
  let repeatDay=today;
  while (off.has(repeatDay)) repeatDay=calendarHistory.shift(repeatDay,-1);
  function ready(task) {
    return reset && repeatDay>lastDate && repeatReady(task,repeatDay);
  }
  for (const task of records) {
    if (used.has(task.id)) continue;
    used.add(task.id);
    if (task.status==='active') {
      carried.push(task);
      continue;
    }
    const requested=ordered.has(task.id);
    let copy=task;
    if (task.status==='done') {
      if (!reset) {rest.push(task);continue;}
      changed=true;
      if (!task.auto) continue;
      copy={...task,id:nextId++,repeatStart:task.repeatStart || lastDate,status:'waiting'};
      remap.set(task.id,copy.id);
      delete copy.completedAt;
      delete copy.completedDay;
      delete copy.completedBottleId;
    }
    if (!requested && !ready(task)) {rest.push(copy);continue;}
    changed=true;
    copy={...copy};
    if (task.status==='jar') {
      sourceBottle ??= task.bottleId;
      if (reminderDue(task,localDay)) {
        copy.reminded=true;
        copy.remindedDay=localDay;
        if (!requested) reminderMoves.set(task.id,task.bottleId);
      }
    }
    assignLocation(copy,'active');
    if (requested) ordered.set(task.id,copy);
    else repeats.push(copy);
  }
  const activeIds=new Set(carried.map(t=>t.id));
  for (const item of ordered.values()) {
    if (!item || activeIds.has(item.id)) continue;
    const task={...item};
    delete task.deposited;
    assignLocation(task,'active');
    activeIds.add(task.id);
    arrived.push(task);
  }
  const next=[...carried,...arrived,...repeats,...rest];
  const live=new Set(next.map(t=>t.id));
  for (const m of mails) for (const item of m.items) live.add(item.id);
  const pending=mails.filter(m=>m.day>today).map(m=>({...m,
    ids:m.ids.map(id=>remap.get(id)??id).filter(id=>live.has(id))}));
  return {next,pending,nextId,changed,sourceBottle,reminderMoves,arrived,due};
}

function calendarMail(day) {
  const button=$('calendar-mail'),mail=mailFor(day);
  button.hidden=!mail && day<firstMailDay();
  if (button.hidden) return;
  button.innerHTML=mailSvg()+'<span></span><b></b>';
  button.className='mail-icon';
  button.querySelector('span').textContent=mailText('Bottle Mail','ボトルメール')+
    (mail?' · '+mailCount(mail):'');
  button.querySelector('b').textContent=mail?'›':'+';
  button.onclick=()=>openMail(day);
}

function deckMap() {return mailMode?mailButtons:deckButtons;}
function switchDeck(next) {
  if (held || inside || gesture || next===mailMode || resetInFlight) return;
  if (!mailMode) saveDeckPosition();
  hideBottleTooltip();
  mailMode=next;
  renderDeck();
  if (mailMode) bottleScroll.scrollLeft=0;
  else restoreDeckPosition();
}

function renderMailDeck() {
  const track=$('mail-track');
  track.hidden=!mailMode;
  bottleTrack.hidden=mailMode;
  $('mail-switch').setAttribute('aria-pressed',String(mailMode));
  $('mail-switch').setAttribute('aria-label',mailMode?mailText('Show bottles','通常ボトルに切り替え'):mailText('Show Bottle Mail','ボトルメールに切り替え'));
  const add=$('add-bottle');
  const markup=mailMode?mailSvg():deckBottleSvg();
  if (add.dataset.mode!==String(mailMode)) {
    add.innerHTML=markup;
    add.dataset.mode=String(mailMode);
    bottleCount.firstElementChild.outerHTML=markup;
  }
  add.classList.toggle('mail-icon',mailMode);
  bottleCount.classList.toggle('mail-icon',mailMode);
  add.setAttribute('aria-label',mailMode?mailText('New Bottle Mail','ボトルメールを作成'):tr('New Bottle'));
  if (!mailMode) return;
  bottleCount.lastElementChild.textContent=mails.length;
  deckToggle.setAttribute('aria-label',mailText('Bottle Mail','ボトルメール')+' '+mails.length);
  const sorted=mails.slice().sort((a,b)=>a.day.localeCompare(b.day));
  const days=new Set(sorted.map(m=>m.day));
  for (const [key,node] of mailButtons) if (!days.has(key)) {
    node.remove();
    mailButtons.delete(key);
  }
  sorted.forEach((mail,i)=>{
    let button=mailButtons.get(mail.day);
    if (!button) {
      button=document.createElement('button');
      button.type='button';
      button.className='bottle-item mail-icon';
      button.innerHTML=mailSvg(mail.day.slice(5).replace('-','/'))+'<span class="bottle-badge"></span>';
      const day=mail.day;
      button.onclick=()=>{if (!held && performance.now()>=deckClickAfter) openMail(day);};
      mailButtons.set(day,button);
    }
    button.lastElementChild.textContent=mailCount(mail);
    button.setAttribute('aria-label',uiDate(calendarHistory.date(mail.day),'full')+' · '+mailCount(mail));
    if (track.children[i]!==button) track.insertBefore(button,track.children[i]??null);
  });
}

function depositMail(task,day) {
  const mail=mailFor(day);
  if (!mail) return false;
  const snapshot=taskSnapshot();
  // A deposit replaces earlier suggestions for this ID. Later reservations
  // can still refer to the task after it is released.
  for (const m of mails) if (m.day<=day) m.ids=m.ids.filter(id=>id!==task.id);
  mail.items.push({...task,deposited:true});
  records=records.filter(t=>t.id!==task.id);
  return commitMail(snapshot);
}

// Commit envelope and task changes together, including undo. A failed write
// must never remove an active bubble or show a successful deposit.
function commitMail(snapshot) {
  const nextHistory=[...history,snapshot].slice(-100);
  if (!persist({history:nextHistory})) {
    ({records,bottles,mails}=snapshot);
    window.alert(mailText('Could not save Bottle Mail.','ボトルメールを保存できませんでした。'));
    if (mailEditor.open) mailEditor.close();
    sync(false);
    return false;
  }
  history=nextHistory;
  sync(false);
  return true;
}

function openMail(day) {
  if (mailEditor.open || resetInFlight || held) return;
  const t=mailText, date=$('mail-date'), repeat=$('mail-repeat'), input=$('mail-input');
  const error=$('mail-error'), create=$('mail-create'), remove=$('mail-delete');
  if (!day) {
    day=firstMailDay();
    while (mailFor(day)) day=calendarHistory.shift(day,1);
  }
  let mail=mailFor(day), candidates=[];
  // An envelope created yesterday can still be edited before today's cutoff.
  date.min=mail && day<firstMailDay()?day:firstMailDay();
  date.value=day;
  repeat.checked=mail?.repeat??false;
  input.value='';
  error.hidden=true;
  $('mail-symbol').innerHTML=mailSvg();
  $('mail-title').textContent=t('Bottle Mail','ボトルメール');
  $('mail-close').textContent=t('Done','完了');
  $('mail-date-label').textContent=t('Arrival date','到着日');
  $('mail-repeat-label').textContent=t('Repeat on arrival','当日のRepeat');
  $('mail-items-title').textContent=t('Scheduled tasks','予約タスク');
  $('mail-options-title').textContent=t('Suggestions','追加候補');
  input.placeholder=t('Add a task','タスクを追加');
  input.setAttribute('aria-label',input.placeholder);
  $('mail-add').querySelector('button').setAttribute('aria-label',input.placeholder);
  create.textContent=t('Create Bottle Mail','予約瓶を作成');
  remove.textContent=t('Delete Bottle Mail','予約瓶を削除');
  function message(text) {
    error.hidden=!text;
    error.textContent=text;
  }
  function valid() {
    if (!date.validity.valid || (date.value<firstMailDay() && date.value!==mail?.day)) {
      message(t('Choose tomorrow or later.','次のRepeat時刻以降の日付を選択してください。'));
      return false;
    }
    return true;
  }
  function update(change) {
    if (!valid()) return false;
    const before=taskSnapshot();
    if (!mail) {
      mail={day:date.value,repeat:repeat.checked,items:[],ids:[]};
      mails.push(mail);
    }
    change(mail);
    return commitMail(before);
  }
  function rowFor(name,action,label,click) {
    const row=document.createElement('div'), text=document.createElement('span');
    const button=document.createElement('button');
    row.className='mail-row';
    text.textContent=name;
    button.type='button';
    button.textContent=action;
    button.setAttribute('aria-label',label+' '+name);
    button.onclick=click;
    row.append(text,button);
    return row;
  }
  function collect() {
    // Re-evaluate only on opening or changing the requested day/mode.
    const selected=new Set(mail?.ids);
    const linked=mails.flatMap(m=>m.items.filter(item=>selected.has(item.id)));
    candidates=[...records,...linked].filter(task=>{
      if (task.status==='done' && !task.auto) return false;
      const deadline=reminderDue(task,date.value) && date.value<=task.dueDate;
      return deadline || (task.auto && !repeat.checked) || selected.has(task.id);
    });
  }
  function renderMail() {
    const items=$('mail-items'), options=$('mail-candidates');
    items.replaceChildren();
    options.replaceChildren();
    remove.hidden=!mail;
    create.hidden=!!mail;
    const time=generationTime.value;
    $('mail-hint').textContent=repeat.checked
      ?t('Opens at '+time+' with scheduled repeats.',time+' に開封。当日分のRepeatも自動で追加します。')
      :t('Opens at '+time+'. Choose repeats individually for this day.',time+' に開封。この日だけRepeatを個別に選べます。');
    const ids=new Set(mail?.ids);
    for (const task of mail?.items??[]) {
      const label=task.deposited?t('Return to Bubble','バブルに戻す'):t('Remove','削除');
      const row=rowFor(task.name,task.deposited?'↩':'×',label,()=>{
        if (update(m=>{
          m.items=m.items.filter(item=>item!==task);
          if (task.deposited) restoreDeposit(task);
        })) renderMail();
      });
      const field=document.createElement('input');
      field.type='text';
      field.value=task.name;
      field.setAttribute('aria-label',t('Task name','タスク名'));
      field.oninput=()=>{
        const name=field.value.trim();
        if (!name || name===task.name) return;
        const old=task.name;
        task.name=name;
        if (!persist()) {
          field.value=task.name=old;
          message(t('Could not save changes.','変更を保存できませんでした。'));
        }
      };
      field.onblur=()=>field.value=task.name;
      row.firstChild.replaceWith(field);
      items.append(row);
    }
    for (const task of candidates) {
      const selected=ids.has(task.id);
      const row=rowFor(task.name,selected?'✓':'+',selected?t('Remove','解除'):t('Add','追加'),()=>{
        if (update(m=>{
          if (selected) m.ids=m.ids.filter(id=>id!==task.id);
          else m.ids.push(task.id);
        })) renderMail();
      });
      const info=document.createElement('small');
      info.textContent=[task.auto?tr('Repeat'):'',task.dueDate?dueLabel(task.dueDate):''].filter(Boolean).join(' · ');
      row.firstChild.append(info);
      row.lastChild.setAttribute('aria-pressed',String(selected));
      options.append(row);
    }
    $('mail-options').hidden=!options.childElementCount;
  }
  function restoreDeposit(task) {
    const copy={...task};
    delete copy.deposited;
    assignLocation(copy,'active');
    if (!records.some(t=>t.id===copy.id)) records.unshift(copy);
  }
  function addInput() {
    const name=input.value.trim();
    if (!name) return true;
    if (!update(m=>m.items.push({id:uid++,name,auto:false}))) return false;
    input.value='';
    renderMail();
    return true;
  }
  date.onchange=()=>{
    message('');
    if (!valid()) {date.value=day;return;}
    const existing=mailFor(date.value);
    if (mail && existing && existing!==mail) {
      date.value=day;
      message(t('That date already has a bottle.','その日付にはすでに予約瓶があります。'));
      return;
    }
    day=date.value;
    if (mail) {
      if (!update(m=>m.day=day)) return;
    } else if (existing) {
      mail=existing;
      repeat.checked=mail.repeat;
    }
    collect();
    renderMail();
  };
  repeat.onchange=()=>{
    if (!update(m=>m.repeat=repeat.checked)) return;
    collect();
    renderMail();
  };
  $('mail-add').onsubmit=event=>{
    event.preventDefault();
    if (addInput()) input.focus();
  };
  create.onclick=()=>{
    if (input.value.trim()) addInput();
    else if (update(()=>{})) mailEditor.close();
  };
  remove.onclick=()=>{
    if (!mail || !confirm(t('Delete this bottle and its new tasks? Deposited tasks return to Bubble.',
      '予約瓶と新規タスクを削除しますか？ 預けたバブルは元に戻ります。'))) return;
    const before=taskSnapshot();
    mail.items.filter(item=>item.deposited).forEach(restoreDeposit);
    mails=mails.filter(m=>m!==mail);
    if (commitMail(before)) mailEditor.close();
  };
  function close() {
    if (addInput()) mailEditor.close();
  }
  $('mail-close').onclick=close;
  mailEditor.oncancel=event=>{event.preventDefault();close();};
  mailEditor.onclick=event=>{
    if (event.target!==mailEditor) return;
    const r=mailEditor.getBoundingClientRect();
    if (event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom) close();
  };
  mailEditor.onclose=()=>{calendar.refresh();checkSchedules();};
  collect();
  renderMail();
  mailEditor.showModal();
  mailEditor.scrollTop=0;
}

// Arrival is a presentation-only projection of already committed records.
// Reuse the real bubble renderer, including task colors and the final layout.
let pendingArrival=null, arrival=null;
function queueMailArrival(ids) {
  if (!reduceMotion.matches && preferences.effects) pendingArrival=ids;
}
function playMailArrival(ms) {
  if (inside || zoom || reduceMotion.matches || !preferences.effects || held || mailEditor.open) {
    arrival=null;
    if (reduceMotion.matches || !preferences.effects) pendingArrival=null;
    return;
  }
  if (pendingArrival) {
    const ids=new Set(pendingArrival);
    const tasks=balls.filter(b=>ids.has(b.id));
    arrival={age:0,tasks,index:new Map(tasks.map((b,i)=>[b.id,i]))};
    pendingArrival=null;
  }
  if (!arrival) return;
  const a=arrival;
  a.age+=ms;
  if (a.age>=2400) {arrival=null;return;}
  a.size=Math.min(82,w*.23,h*.16);
  a.x=lerpMail(-a.size,w*.47,smoothRise(a.age/810))+
    (w*.53+a.size)*smoothRise((a.age-1700)/700);
  a.y=h*.69+4*Math.sin(a.age/190);
  a.angle=.065*Math.sin(a.age/225)-.14*(1-smoothRise(a.age/850));
}
function lerpMail(x,y,t) {return x+(y-x)*t;}
function launchTime(i,count) {return 850+650*i/Math.max(1,count-1);}
function arrivalBubble(b) {
  const i=arrival.index.get(b.id);
  if (i==null) return b;
  const t=(arrival.age-launchTime(i,arrival.tasks.length))/830;
  if (t<=0) return {x:b.x,y:b.y,r:0};
  if (t>=1) return b;
  const k=smoothRise(t);
  return {x:lerpMail(w*.47,b.x,k)+Math.sin(t*Math.PI)*9*Math.cos(i*2),
    y:lerpMail(h*.69-arrival.size*.9,b.y,k)-Math.sin(t*Math.PI)*Math.min(60,h*.11),
    r:lerpMail(5,b.r,k)};
}
function drawMailArrival() {
  if (!arrival) return;
  const {age,x,y,angle,size,tasks}=arrival;
  c.save();
  c.globalAlpha=smoothRise(age/300)*(1-smoothRise((age-2000)/400));
  c.strokeStyle=preferences.dark?'#80c9c47a':'#57999766';
  c.lineWidth=1.5;
  for (let wave=0;wave<2;wave++) {
    c.beginPath();
    for (let k=0;k<=w+8;k+=8) {
      const v=y+size*.25+wave*7+4*Math.sin(k/43-age/260+wave);
      if (!k) c.moveTo(k,v); else c.lineTo(k,v);
    }
    c.stroke();
  }
  c.translate(x,y);
  c.rotate(angle);
  c.scale(size/100,size/100);
  c.translate(-50,-67);
  c.beginPath();
  c.moveTo(38,5); c.lineTo(38,40);
  c.bezierCurveTo(38,54,10,49,10,75);
  c.lineTo(10,116);c.quadraticCurveTo(10,130,24,130);
  c.lineTo(76,130);c.quadraticCurveTo(90,130,90,116);
  c.lineTo(90,75);c.bezierCurveTo(90,49,62,54,62,40);
  c.lineTo(62,5);c.closePath();
  c.fillStyle=preferences.dark?'#28494dec':'#dbf2f0ef';
  c.fill();c.strokeStyle='#529894';c.lineWidth=2.4;c.stroke();
  c.fillStyle='#529894';c.fillRect(33,4,34,4);
  const lift=smoothRise((age-560)/470);
  c.save();
  c.globalAlpha*=1-lift;
  c.translate(50+lift*24,-lift*43);
  c.rotate(.58*lift);
  c.fillStyle='#b9875c';c.fillRect(-13,-11,26,16);
  c.restore();
  const first=Math.max(0,Math.ceil((age-850)*Math.max(1,tasks.length-1)/650));
  for (let i=first;i<Math.min(first+9,tasks.length);i++) {
    const t=smoothRise((age-launchTime(i,tasks.length)+200)/200);
    c.beginPath();
    c.arc(50+((i%3)-1)*20*(1-t),lerpMail(110-20*Math.floor((i-first)/3),4,t),9,0,T);
    c.fillStyle=css(tasks[i].col);c.fill();
  }
  c.restore();
}
