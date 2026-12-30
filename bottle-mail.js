'use strict';

// Owned items live in the envelope until delivery. Candidate IDs only refer
// to live tasks, so a completed/deleted deadline cannot be recreated by mail.
const mailText=(en,ja)=>isJapanese()?ja:en;
const mailFor=day=>mails.find(mail=>mail.day===day);
const firstMailDay=()=>calendarHistory.shift(dateKey(0),1);
const mailCount=mail=>mail.items.length+mail.ids.length;
let mailMode=false, mailPages=[];
function deckPages() { return mailMode?mailPages:bottles; }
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
    const owned=new Map(mail.items.map(item=>[item.id,item]));
    for (const id of mailOrder(mail)) if (!ordered.get(id)) ordered.set(id,owned.get(id)??null);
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
    delete task.sourceId;
    assignLocation(task,'active');
    activeIds.add(task.id);
    arrived.push(task);
  }
  const next=[...carried,...arrived,...repeats,...rest];
  const live=new Set(next.map(t=>t.id));
  for (const m of mails) for (const item of m.items) live.add(item.id);
  const pending=mails.filter(m=>m.day>today).map(m=>({...m,
    ids:m.ids.map(id=>remap.get(id)??id).filter(id=>live.has(id)),
    order:mailOrder(m).map(id=>remap.get(id)??id)}));
  return {next,pending,nextId,changed,sourceBottle,reminderMoves,arrived,due};
}

// New and linked tasks share the same display and delivery order.
function mailOrder(mail) {
  const ids=new Set([...mail.items.map(t=>t.id),...mail.ids]);
  const order=(mail.order||[]).filter(id=>ids.delete(id));
  return order.concat([...ids]);
}
function mailTaskIndex() {
  const index=new Map(records.map(task=>[task.id,task]));
  for (const mail of mails) for (const task of mail.items) index.set(task.id,task);
  return index;
}
function scheduledTasks(mail,index) {
  if (!mail) return [];
  index??=mailTaskIndex();
  return mailOrder(mail).map(id=>index.get(id)).filter(Boolean);
}
function syncMailScenes() {
  if (!mailMode) return;
  const index=mailTaskIndex();
  for (const mail of mails) {
    const scene=bottleScenes.get(mail.day)??{time:0,bubbles:[]};
    const tasks=scheduledTasks(mail,index).map(task=>({...task,status:'jar'}));
    scene.bubbles=reconcileBubbles(scene.bubbles,tasks,true);
    bottleScenes.set(mail.day,scene);
  }
  if (inside && !mailFor(selectedBottle)) open(false);
}
function mailDot(task,index,count) {
  const dot=document.createElement('span');
  dot.className='check';
  dot.style.borderColor=css(taskColor(task,index,count));
  return dot;
}

function calendarMail(day) {
  const button=$('calendar-mail'),mail=mailFor(day);
  const list=$('calendar-reservations');
  list.replaceChildren();
  const tasks=scheduledTasks(mail);
  tasks.forEach((task,i)=>{
    const row=document.createElement('button');
    row.type='button';
    row.className='bottle-task';
    const label=document.createElement('span');
    label.className='name';
    label.textContent=displayName(task.name);
    row.append(mailDot(task,i,tasks.length),label);
    if (task.dueDate) {
      const date=document.createElement('small');
      date.textContent=dueLabel(task.dueDate);
      row.append(date);
    }
    row.onclick=()=>openMail(day);
    list.append(row);
  });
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
function settleDeck(offset) {
  if (reduceMotion.matches || !deckStrip.animate) return;
  deckStrip.getAnimations().forEach(a=>a.cancel());
  deckStrip.animate([{transform:'translateY('+offset+'px)',opacity:.36},
    {transform:'translateY(0)',opacity:1}],{duration:240,easing:'cubic-bezier(.2,.75,.25,1)'});
}
function switchDeck(next,direction=next?-1:1) {
  if (held || inside || gesture || next===mailMode || resetInFlight) return;
  if (!mailMode) saveDeckPosition();
  mailMode=next;
  selectedBottle=next ? null : bottles[0]?.id ?? null;
  syncMailScenes();
  renderDeck();
  if (mailMode) bottleScroll.scrollLeft=0;
  else restoreDeckPosition();
  if (direction && !bottleScroll.inert) settleDeck(-direction*46);
}

function renderMailDeck() {
  const track=$('mail-track');
  track.hidden=!mailMode;
  bottleTrack.hidden=mailMode;
  const add=$('add-bottle');
  const markup=mailMode?mailSvg():deckBottleSvg();
  if (add.dataset.mode!==String(mailMode)) {
    add.innerHTML=markup;
    add.dataset.mode=String(mailMode);
  }
  add.classList.toggle('mail-icon',mailMode);
  add.setAttribute('aria-label',mailMode?mailText('New Bottle Mail','ボトルメールを作成'):tr('New Bottle'));
  if (!mailMode) return;
  const sorted=mails.slice().sort((a,b)=>a.day.localeCompare(b.day));
  mailPages=sorted.map(m=>({id:m.day,color:'#428c89',name:uiDate(calendarHistory.date(m.day),'short')}));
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
      button.innerHTML='<span class="bottle-art">'+mailSvg(mail.day.slice(5).replace('-','/'))+'</span><span class="bottle-badge"></span>';
      const day=mail.day;
      button.querySelector('.mail-cork').insertAdjacentHTML('beforebegin','<g class="mini-notes"></g>'+miniatureGradient('deck-'+day));
      button.onclick=()=>{if (!held && performance.now()>=deckClickAfter) open(true,day);};
      mailButtons.set(day,button);
    }
    syncMiniatures(button,bottleScenes.get(mail.day),mail.day);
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
  mail.order=mailOrder(mail);
  mail.items.unshift({...task,deposited:true});
  mail.order.unshift(task.id);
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

// Linked suggestions share a source until acted on. Completing or taking
// one out creates a single occurrence, never a second repeat generator.
function mailOccurrence(source) {
  const copy={...source,id:uid++,auto:false};
  assignLocation(copy,'active');
  for (const key of ['repeatDays','deposited','remindedDay','reminded','sourceId']) delete copy[key];
  return copy;
}
function takeMailTask(mail,id,status) {
  const owned=mail.items.find(task=>task.id===id);
  const source=owned || mailTaskIndex().get(id);
  if (!source || (!owned && !mail.ids.includes(id))) return null;
  const before=taskSnapshot();
  const task=owned?{...owned}:mailOccurrence(source);
  delete task.deposited;
  delete task.sourceId;
  releaseReservation(mail,id);
  assignLocation(task,status);
  records.unshift(task);
  return commitMail(before)?task:null;
}

function releaseReservation(mail,id) {
  const item=mail.items.find(t=>t.id===id);
  mail.ids=mail.ids.filter(key=>key!==id);
  mail.items=mail.items.filter(t=>t.id!==id);
  mail.order=mailOrder(mail);
  if (item?.deposited && !records.some(t=>t.id===id)) {
    const copy={...item};
    delete copy.deposited;
    assignLocation(copy,'active');
    records.unshift(copy);
  }
}

const mailDateSheet=document.getElementById('mail-date-sheet');
for (const target of [document.querySelector('.mail-date-field'),document.getElementById('mail-date-label')]) {
  const icon=document.querySelector('#calendartab svg').cloneNode(true);
  icon.querySelector('text').remove();
  target.append(icon);
}

function withRepeats(source) {
  const ids=new Set(mailOrder(source));
  const extra=records.filter(task=>task.auto&&!ids.has(task.id)).map(task=>task.id);
  return {...source,repeat:false,ids:source.ids.concat(extra),order:[...ids,...extra]};
}

// The same date form creates a bottle or stages a change to an existing one.
function chooseMailDate(day,changeDay) {
  const date=$('mail-date'), save=$('mail-save'), error=$('mail-error');
  const caption=mailText('Arrival date','到着日');
  $('mail-date-title').textContent=changeDay?mailText('Edit Bottle Mail','ボトルメールを編集'):mailText('New Bottle Mail','ボトルメールを作成');
  $('mail-date-caption').textContent=caption;
  $('mail-date-close').setAttribute('aria-label',tr('Close'));
  $('mail-date-close').onclick=()=>mailDateSheet.close();
  date.value=day || '';
  function refresh() {
    const existing=mailFor(date.value);
    const past=date.value && date.value<firstMailDay();
    const conflict=changeDay && existing && date.value!==day;
    $('mail-date-display').textContent=date.value?uiDate(calendarHistory.date(date.value),'full'):mailText('Select date','日付を選択');
    save.textContent=changeDay || existing?mailText('Edit','編集'):tr('Create');
    save.disabled=!date.validity.valid || !!past || !!conflict || !!changeDay && date.value===day;
    error.hidden=!conflict && !past;
    error.textContent=past?mailText('Choose tomorrow or later.','明日以降の日付を選択してください。'):
      conflict?mailText('That date already has a bottle.','その日付にはすでに予約瓶があります。'):'';
    return !save.disabled;
  }
  date.oninput=date.onchange=refresh;
  $('mail-date-form').onsubmit=event=>{
    event.preventDefault();
    const next=date.value;
    if (!refresh()) return;
    if (changeDay) {
      if (changeDay(next)) mailDateSheet.close();
      return;
    }
    if (!mailFor(next)) {
      const before=taskSnapshot();
      mails.push(withRepeats({day:next,items:[],ids:[]}));
      if (!commitMail(before)) return;
    }
    mailDateSheet.close();
    openMail(next);
  };
  refresh();
  mailDateSheet.showModal();
}

function openMail(day) {
  if (mailEditor.open || mailDateSheet.open || resetInFlight || held) return;
  let mail=mailFor(day);
  if (!mail) return chooseMailDate(day);
  const t=mailText, input=$('mail-input'), done=$('mail-close');
  const remove=$('mail-delete'), undo=$('mail-undo');
  const items=$('mail-items'), scroll=$('mail-scroll'), confirmSheet=$('mail-confirm');
  const details=$('mail-add').querySelector('.entry-toggle');
  const steps=[], tabs=[...$('mail-tabs').children];
  let candidates=[], moving, tabIndex=0;
  function fields() {
    $('mail-date-label').firstElementChild.textContent=uiDate(calendarHistory.date(day),'full');
  }
  done.innerHTML=bulkIcon('M6 6l12 12M18 6 6 18');
  done.setAttribute('aria-label',tr('Close'));
  fields();
  input.value='';
  details.innerHTML=$('task-entry').querySelector('.entry-toggle').innerHTML;
  details.classList.remove('has-options');
  details.setAttribute('aria-label',tr('Task details'));
  $('mail-time').textContent=generationTime.value;
  $('mail-items-title').textContent=t('Scheduled','予約済み');
  $('mail-suggestions').textContent=t('Suggestions','候補');
  items.dataset.empty=t('No tasks yet','予約タスクはありません');
  tabs[0].textContent=t('Due dates','締切');
  tabs[1].textContent=t('Repeat','リピート');
  tabs.forEach((button,i)=>button.onclick=()=>{tabIndex=i;renderMail();});
  input.placeholder=tr('Add a task');
  input.setAttribute('aria-label',input.placeholder);
  $('mail-add').querySelector('[type=submit]').setAttribute('aria-label',input.placeholder);
  remove.innerHTML=trashIcon;
  remove.setAttribute('aria-label',t('Delete Bottle Mail','予約瓶を削除'));
  undo.innerHTML=undoIcon;
  undo.setAttribute('aria-label',tr('Undo'));
  function update(change) {
    const before=taskSnapshot(), priorDay=day;
    if (mail.repeat) Object.assign(mail,withRepeats(mail));
    mail.order=mailOrder(mail);
    change(mail);
    mail.order=mailOrder(mail);
    day=mail.day;
    if (inside && mailMode && selectedBottle===priorDay) selectedBottle=day;
    if (!commitMail(before)) return false;
    steps.push({before,priorDay});
    undo.disabled=false;
    return true;
  }
  function collect() {
    candidates=records.filter(task=>task.auto || (day && task.status!=='done' &&
      reminderDue(task,day) && day<=task.dueDate));
  }
  function positions() {
    const map=new Map();
    if (!reduceMotion.matches) for (const row of scroll.querySelectorAll('[data-task]')) {
      map.set(row.dataset.task,row.getBoundingClientRect().top);
    }
    return map;
  }
  function animateRows(before) {
    if (reduceMotion.matches) return;
    for (const row of scroll.querySelectorAll('[data-task]')) {
      const top=before.get(row.dataset.task);
      const distance=top===undefined?12:top-row.getBoundingClientRect().top;
      if (Math.abs(distance)<1) continue;
      row.animate([{transform:'translateY('+distance+'px)',opacity:top===undefined?0:.72},
        {transform:'translateY(0)',opacity:1}],{duration:260,easing:'cubic-bezier(.22,1,.36,1)'});
    }
  }
  function rowFor(task,index,total,scheduled) {
    const row=document.createElement('div');
    row.className='bottle-task';
    row.dataset.task=task.id;
    const owned=scheduled && mail.items.includes(task);
    const label=document.createElement(scheduled?'button':'span');
    label.className='name';
    label.textContent=displayName(task.name);
    if (task.dueDate) {
      const info=document.createElement('small');
      info.textContent=dueLabel(task.dueDate);
      label.append(info);
    }
    if (scheduled) {
      label.type='button';
      label.setAttribute('aria-label',tr('Edit task: ')+task.name);
      label.onclick=()=>{
        const top=scroll.scrollTop, previous=history.at(-1);
        mailEditor.onclose=null;
        mailEditor.close();
        showTaskEditor(task,label,null,null,{day,resume(){
          mail=mailFor(day);
          if (!mail) return;
          if (history.at(-1)!==previous && history.length) steps.push({before:history.at(-1),priorDay:day});
          collect();
          renderMail();
          mailEditor.onclose=finishMail;
          mailEditor.showModal();
          scroll.scrollTop=top;
        }});
      };
    }
    const action=document.createElement('button');
    action.type='button';
    if (scheduled) {
      action.className='mail-minus';
      action.innerHTML='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h10"/></svg>';
      action.setAttribute('aria-label',(task.deposited?t('Return to Bubble','バブルに戻す'):t('Unschedule','予約を解除'))+' '+task.name);
      action.onclick=()=>{
        update(m=>{
          if (inside && mailMode && owned && !task.deposited) queueBubbleRemoval(task.id);
          releaseReservation(m,task.id);
        });
        collect();
        renderMail();
      };
      const handle=document.createElement('button');
      handle.type='button';
      handle.className='handle';
      handle.innerHTML=gripIcon;
      handle.setAttribute('aria-label',tr('Reorder ')+task.name);
      handle.onpointerdown=e=>{
        if (moving || !e.isPrimary || e.button!==0) return;
        e.preventDefault();
        items.setPointerCapture(e.pointerId);
        moving={id:e.pointerId,row,offset:e.clientY-row.getBoundingClientRect().top};
        row.classList.add('sorting');
      };
      handle.onkeydown=e=>{
        if (!['ArrowUp','ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        const next=index+(e.key==='ArrowDown'?1:-1);
        if (next<0 || next>=total) return;
        if (update(m=>{
          const order=mailOrder(m);
          order.splice(next,0,...order.splice(index,1));
          m.order=order;
        })) {renderMail();items.children[next].querySelector('.handle').focus();}
      };
      row.append(mailDot(task,index,total),label,action,handle);
      row.onclick=e=>{if (!e.target.closest('button')) label.click();};
    } else {
      action.className='mail-plus';
      action.textContent='+';
      action.setAttribute('aria-label',t('Add ','追加 ')+task.name);
      action.onclick=()=>{
        update(m=>{m.ids.unshift(task.id);m.order.unshift(task.id);});
        renderMail(true);
      };
      row.append(mailDot(task,index,total),label,action);
    }
    if (task.auto) {
      const icon=document.createElement('span');
      icon.className='mail-repeat-icon';
      icon.setAttribute('role','img');
      icon.setAttribute('aria-label',tr('Repeat'));
      icon.innerHTML=document.querySelector('.reset-clock svg').outerHTML;
      label.insertBefore(icon,label.querySelector('small'));
    }
    return row;
  }
  items.onpointermove=e=>{
    if (!moving || moving.id!==e.pointerId) return;
    const {row,offset}=moving;
    const box=scroll.getBoundingClientRect();
    if (e.clientY<box.top+36) scroll.scrollTop-=9;
    if (e.clientY>box.bottom-36) scroll.scrollTop+=9;
    row.style.transform='';
    const before=[...items.children].find(other=>{
      const r=other.getBoundingClientRect();
      return other!==row && e.clientY<r.top+r.height/2;
    });
    items.insertBefore(row,before??null);
    row.style.transform='translateY('+(e.clientY-offset-row.getBoundingClientRect().top)+'px)';
  };
  items.onpointerup=items.onpointercancel=items.onlostpointercapture=e=>{
    if (!moving || moving.id!==e.pointerId) return;
    moving=null;
    const order=[...items.children].map(row=>Number(row.dataset.task));
    if (e.type==='pointerup' && order.join()!==mailOrder(mail.repeat?withRepeats(mail):mail).join()) update(m=>m.order=order);
    renderMail();
  };
  function renderMail(toTop=false) {
    const before=positions();
    const scrollTop=toTop?0:scroll.scrollTop;
    remove.disabled=false;
    undo.disabled=!steps.length;
    const index=mailTaskIndex();
    for (const item of mail.items) index.set(item.id,item);
    const scheduled=scheduledTasks(mail.repeat?withRepeats(mail):mail,index);
    const ids=new Set(scheduled.map(t=>t.sourceId??t.id));
    items.replaceChildren(...scheduled.map((task,i)=>rowFor(task,i,scheduled.length,true)));
    tabs.forEach((button,i)=>{
      const section=$(button.getAttribute('aria-controls'));
      button.setAttribute('aria-pressed',String(i===tabIndex));
      section.hidden=i!==tabIndex;
      const list=section.lastElementChild;
      list.replaceChildren();
      if (section.hidden) return;
      const tasks=candidates.filter(task=>!ids.has(task.id) &&
        (i===1 ? task.auto : day && reminderDue(task,day) && day<=task.dueDate));
      list.dataset.empty=t('No suggestions','候補はありません');
      list.replaceChildren(...tasks.map((task,j)=>rowFor(task,j,tasks.length,false)));
    });
    scroll.scrollTop=scrollTop;
    animateRows(before);
  }
  const submit=setupTaskEntry(details,()=>null,input,()=>renderMail(true),task=>
    update(m=>{
      const id=uid++;
      m.items.unshift({id,...task,auto:!!task.auto});
      m.order.unshift(id);
    }));
  $('mail-date-label').onclick=()=>chooseMailDate(day,next=>{
    if (mailFor(next) || !update(m=>m.day=next)) return false;
    fields();
    collect();
    renderMail();
    return true;
  });
  undo.onclick=()=>{
    const step=steps.at(-1);
    if (!step || history.at(-1)!==step.before) return;
    const {before,priorDay}=step;
    const nextHistory=history.slice(0,-1);
    if (!persist({...before,history:nextHistory})) return;
    history=nextHistory;
    steps.pop();
    if (inside && mailMode && selectedBottle===day) selectedBottle=priorDay;
    day=priorDay;
    ({records,bottles,mails}=before);
    mail=mailFor(day);
    fields();
    sync(false);
    collect();
    renderMail();
  };
  remove.onclick=()=>{
    $('mail-question').textContent=t('Delete Bottle Mail','ボトルメールを削除');
    $('mail-discard').innerHTML=trashIcon;
    $('mail-discard').append(tr('Delete'));
    $('mail-cancel').textContent=tr('Cancel');
    confirmSheet.showModal();
  };
  $('mail-cancel').onclick=()=>confirmSheet.close();
  $('mail-discard').onclick=()=>{
    confirmSheet.close();
    const before=taskSnapshot();
    for (const item of mail.items) if (item.deposited) releaseReservation(mail,item.id);
    mails=mails.filter(m=>m!==mail);
    if (commitMail(before)) mailEditor.close();
  };
  function close() {
    if (input.value.trim() && !submit()) return;
    mailEditor.close();
  }
  done.onclick=close;
  mailEditor.oncancel=e=>{e.preventDefault();close();};
  mailEditor.onclick=e=>{
    if (e.target!==mailEditor) return;
    const r=mailEditor.getBoundingClientRect();
    if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) close();
  };
  function finishMail() {calendar.refresh();checkSchedules();}
  mailEditor.onclose=finishMail;
  collect();
  renderMail();
  mailEditor.showModal();
  scroll.scrollTop=0;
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
