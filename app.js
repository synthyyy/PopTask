'use strict';const $=id=>document.getElementById(id),root=$('root'),cv=document.querySelector('canvas'),c=cv.getContext('2d'),T=Math.PI*2,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));const undoIcon='<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5 3 11l6 6M3 11h11c8 0 8 9 1 9"/></svg>',gripIcon='<svg width="22" height="24" viewBox="0 0 22 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6H18M4 12H18M4 18H18"/></svg>',trashIcon='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/></svg>';
const palette=[[239,103,115],[246,157,103],[239,195,112],[182,202,135],[119,195,180],[116,174,214],[151,166,209],[177,188,205]];function color(i,n){let x=i/Math.max(1,n-1)*7,j=Math.min(6,Math.floor(x)),f=x-j;return palette[j].map((v,k)=>v+(palette[j+1][k]-v)*f)}const css=a=>'rgb('+a.map(Math.round).join(',')+')';const STORAGE_KEY = 'poptask.state.v1';

// Text inputs match :focus-visible even on touch. Reserve their ring for Tab navigation.
document.addEventListener('keydown', event => {
  if (event.key === 'Tab') document.documentElement.classList.add('keyboard-nav');
}, true);
document.addEventListener('pointerdown', () => {
  document.documentElement.classList.remove('keyboard-nav');
}, true);

for (const type of ['selectstart', 'contextmenu']) {
  document.addEventListener(type, event => {
    const target = event.target instanceof Element ? event.target : event.target.parentElement;
    if (!target?.closest('input, textarea')) event.preventDefault();
  });
}
for (const type of ['gesturestart', 'gesturechange']) {
  document.addEventListener(type, event => event.preventDefault(), { passive: false });
}

let lastTouchEnd;
let editorPress = null;

// An editor can appear under the finger before release. Consume that gesture
// and its compatibility mouse events, never the next intentional tap.
function consumeEditorPress(pointerId) {
  editorPress = {pointerId};
  lastTouchEnd = undefined;
}
function expireEditorPress() {
  const press = editorPress;
  setTimeout(() => { if (editorPress === press) editorPress = null; }, 600);
}
document.addEventListener('pointerdown', event => {
  if (event.isPrimary) editorPress = null;
}, true);
document.addEventListener('pointerup', event => {
  if (editorPress?.pointerId !== event.pointerId) return;
  expireEditorPress();
  event.preventDefault();
  event.stopImmediatePropagation();
}, true);
document.addEventListener('pointercancel', event => {
  if (editorPress?.pointerId === event.pointerId) editorPress = null;
}, true);
document.addEventListener('touchend', event => {
  if (editorPress === null) return;
  if (event.cancelable) event.preventDefault();
  event.stopImmediatePropagation();
}, {capture:true, passive:false});
for (const type of ['mousedown','mouseup','click']) {
  document.addEventListener(type, event => {
    if (editorPress === null || event.detail === 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (type === 'click') editorPress = null;
  }, true);
}
document.addEventListener('touchend', event => {
  if (event.touches.length || event.changedTouches.length !== 1) return;
  // A long press can open an editor under the finger before touchend.
  if (event.target.closest('#list') && document.querySelector('.overlay:not([hidden])')) {
    event.preventDefault();
    lastTouchEnd = undefined;
    return;
  }
  // Select and Close share a position, and consecutive row taps are intentional.
  if (event.target.closest('.select-bar, .select-task, #bulk-actions, #bulk-modal, .inline-entry, .entry-toggle')) {
    lastTouchEnd = undefined;
    return;
  }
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
const DEFAULT_GENERATION_MINUTE = 4 * 60;
const LEGACY_GENERATION_MINUTE = 0;
const BOTTLE_COLORS = [
  ['Blue gray', '#8394a5'],
  ['Pink', '#c67f91'],
  ['Orange', '#bf875c'],
  ['Green', '#759a78'],
  ['Light blue', '#6499b7'],
  ['Purple', '#8d84ad'],
];
const DEFAULT_BOTTLE = { id: 0, name: 'Bottle', color: BOTTLE_COLORS[0][1] };
const BUBBLE_EDIT_MS = 500;
const BUBBLE_DRAG_PX = 8;
const BUBBLE_MORPH_MS = 450;
const BURST_CONFIG = {
  shrinkDurationMs: 100, // 収縮時間（ミリ秒）
  expandDurationMs: 150, // 膨張時間（ミリ秒）
  shrinkScale: .2, // 収縮後の大きさ（1で元の大きさ）
  expandScale: 1.5, // 破裂直前の大きさ（1.5で150%）
  particleSizeMultiplier: 1.3, // 飛び散る気泡の半径の倍率（全体を大きくするならここ）
  particleCount: 70, // 気泡の数
  particleLeadMin: 12, // 膜の外側へ飛ぶ最短距離（px）
  particleLeadMax: 58, // 膜の外側へ飛ぶ最長距離（px）
  particleRadiusMin: .5, // 倍率をかける前の最小半径（px）
  particleRadiusMax: 2.5, // 倍率をかける前の最大半径（px）
  afterglowDurationMs: 1300, // 破裂後の余韻（ミリ秒）
  preserveBurstShape: true, // trueで完了時の凹みを維持
};
const BOTTLE_DELETE_SWIPE_PX = 120;
const ACTIVE_PRIORITY_SCALES = [1, .89, .78, .67, .56];
const resetIcon = '<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 3l5 5-5 5M18 8h-7a6.5 6.5 0 1 0 6.3 8"/></svg>';
const LIST_LONG_PRESS_MS = 480;

function migrateSnapshot(snapshot) {
  const records = Array.isArray(snapshot) ? snapshot : snapshot.records;
  const bottles = snapshot.bottles ?? [{ ...DEFAULT_BOTTLE }];
  return {
    records: records.map(task => task.status === 'jar' && task.bottleId == null
      ? { ...task, bottleId: bottles[0].id }
      : task),
    bottles,
    mails:snapshot.mails ?? [],
    archiveUndo: snapshot.archiveUndo,
  };
}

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
    if (raw) {
      const saved = JSON.parse(raw);
      // Older versions could mark the day before its newly configured cutoff arrived.
      const now = new Date();
      const cutoffDay = dateKey(saved.generationMinute ?? LEGACY_GENERATION_MINUTE, now);
      const lastDate = !saved.generationScheduleVersion &&
        saved.lastDate === dateKey(0, now) && saved.lastDate > cutoffDay
        ? cutoffDay
        : saved.lastDate;
      return {
        ...saved,
        ...migrateSnapshot(saved),
        lastDate,
        history: (saved.history ?? []).map(migrateSnapshot),
      };
    }
  } catch (error) {
    console.error('PopTask could not read saved state', error);
  }
  const names = ['資料を作る', '英語を勉強する', '食材を買う', '運動する', 'メールに返信する', '洗濯する', '本を読む', '部屋を片付ける'];
  return {
    records: names.map((name, id) => ({ name, id, status: 'active', auto: [1, 3, 6].includes(id) })),
    uid: names.length,
    bottles: [{ ...DEFAULT_BOTTLE }],
    generationMinute: DEFAULT_GENERATION_MINUTE,
    lastDate: dateKey(DEFAULT_GENERATION_MINUTE),
    history: [],
  };
}

let { preferences = {}, records, bottles, mails = [], uid, nextBottleId = 1, generationMinute = LEGACY_GENERATION_MINUTE, lastDate, reportDay, scheduleRevision = 0, history = [], collapsedGroups = [], bottleSectionsInitialized = false } = loadState();
const BUBBLE_SPEED = {still:0, slow:.5, normal:1, fast:2};
preferences = {
  dark:false, language:'en', effects:true, speed:preferences.slow ? 'slow' : 'normal',
  size:'priority', colorMode:'multi', tint:'#6499b7', ...preferences,
};
delete preferences.slow;
const appWindow = window.parent !== window && location.search === '?portrait' &&
  window.frameElement?.id === 'portrait-app' ? window.parent : window;
function applyAppearance() {
  document.documentElement.classList.toggle('dark', preferences.dark);
  const theme = preferences.dark ? '#101925' : '#f7f8fb';
  document.querySelector('meta[name="theme-color"]').content = theme;
  if (appWindow !== window) {
    appWindow.document.querySelector('meta[name="theme-color"]').content = theme;
    appWindow.document.documentElement.style.background = theme;
  }
}
applyAppearance();
lastDate ??= dateKey(generationMinute);
reportDay ??= lastDate;
const collapsed = new Set(collapsedGroups);
if (!bottleSectionsInitialized) bottles.forEach(bottle => collapsed.add('jar-' + bottle.id));
const bottleTrack = $('bottle-track');
const bottleScroll = $('bottle-scroll');
let selectedBottle = bottles[0]?.id ?? null;
let bottleOrigin = null;
let bottleSwipe = null;
let bottleBarUntil = 0;
let deckInputUntil = 0;
const BOTTLE_BAR_MS = 550;
let bottlePull = 0;
let bottleSession = null;
let undoSlideFrom = null;
let bottleSlide = 0; // Horizontal offset in canvas widths.
function adjacentBottle() {
  if (!bottleSlide) return null;
  if (undoSlideFrom) return undoSlideFrom;
  const pages=deckPages();
  const index = pages.findIndex(item => item.id === selectedBottle);
  return index < 0 ? null : pages[index - Math.sign(bottleSlide)];
}
const editBottle = $('edit-bottle');
const editTasks = $('edit-tasks');
const EDIT_RADIUS = 20;
const EDIT_INSET = EDIT_RADIUS + 14;
editTasks.style.width = editTasks.style.height = 2 * EDIT_RADIUS + 'px';
let editBubble = null;
function syncEditBubble() {
  if (!balls.length) editBubble = null;
  else if (!editBubble) {
    const grey = [157,179,201];
    editBubble = {id: 101, edit: true, x:w-EDIT_INSET, y:EDIT_INSET, r:EDIT_RADIUS, col:grey, target:grey, shape:Array(48).fill(1)};
  }
  editTasks.hidden = !editBubble || inside;
}
let editingBottle = null;
let bottleEditorTrigger = null;
const deckButtons = new Map();
const bottleScenes = new Map();
let activeSceneTime = 0;
let tab = 'bubble';
let inside=false,gesture=null,held=null,zoom=0,w=320,h=460,balls=[],notes=[],pops=[],afterglows=[],waves=[],last=0;
function persist(overrides = {}) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      records, bottles, mails, uid, nextBottleId, generationMinute, lastDate, reportDay, generationScheduleVersion: 1,
      preferences, history, bottleSectionsInitialized: true, collapsedGroups: [...collapsed],
      scheduleRevision, ...overrides,
    }));
    return true;
  } catch (error) {
    console.error('PopTask could not save state', error);
    return false;
  }
}

// Session membership follows the actual snapshot even when history rolls over.
function taskSnapshot(source = selectedBottle) {
  const snapshot = structuredClone({ records, bottles, mails });
  bottleSession?.set(snapshot, source);
  return snapshot;
}
// Only the first snapshot of an editor reaches its parent or the main Undo stack.
let editSession = null;
function rememberChange(snapshot) {
  if (editSession) {
    editSession.steps.push(snapshot);
    editSession.undo.disabled = false;
    return;
  }
  history.push(snapshot);
  if (history.length > 100) history.shift();
}

function save(source) {
  // Finish a bottle-name edit before a separate task operation is recorded.
  if (editSession?.timer && editSession.form === bottleForm) flushEditor(bottleForm);
  rememberChange(taskSnapshot(source));
}

// Count local reset days, including across daylight saving changes.
function repeatDate(task) {
  const start = task.repeatStart || (task.completedAt ? dateKey(generationMinute,new Date(task.completedAt)) : lastDate);
  return calendarHistory.shift(start, task.repeatDays || 1);
}
function repeatReady(task, day) {
  return task.auto && (!task.repeatDays || repeatDate(task) <= day);
}

function reminderDue(task, day) {
  return Boolean(task.dueDate && task.remindDays != null &&
    calendarHistory.shift(task.dueDate, -task.remindDays) <= day);
}

// A reminder returned to a bottle stays there through the rest of the local day.
function reminderReady(task, day) {
  if (!reminderDue(task,day)) return false;
  if (!task.reminded) return true;
  return task.status === 'jar' && (task.remindedDay || task.repeatStart || lastDate) < day;
}

function assignLocation(record, status, bottleId) {
  if (status === 'active') delete record.repeatStart;
  else if (record.status !== status) record.repeatStart = dateKey(generationMinute);
  if (status === 'jar' && record.status !== 'jar' && record.reminded) {
    record.remindedDay = calendarHistory.key(new Date());
  }
  if (status === 'done' && record.status !== 'done') {
    record.completedAt = Date.now();
    record.completedDay = calendarHistory.key(new Date(record.completedAt));
  }
  if (status !== 'done') {
    delete record.completedAt;
    delete record.completedDay;
  }
  if (status === 'done' && record.status === 'jar') {
    record.completedBottleId = record.bottleId;
  } else if (status !== 'done') {
    delete record.completedBottleId;
  }
  record.status = status;
  if (status === 'jar') record.bottleId = bottleId;
  else delete record.bottleId;
}

function completedDestination(task) {
  const bottle = bottles.find(item => item.id === task.completedBottleId);
  return bottle ? { status: 'jar', bottleId: bottle.id } : { status: 'active' };
}

function restoreCompleted(task, slot) {
  const { status, bottleId } = completedDestination(task);
  const sizes = rememberRows();
  const group = slot.closest('.list-group');
  const next = slot.nextElementSibling?.dataset.id;
  const height = slot.offsetHeight;
  const groupHeight = group.offsetHeight;
  change(task, status, bottleId);
  if (!sizes) return;
  revealRestoredRows(sizes);

  // Retain only an inert visual copy while the new task state is already live.
  const done = $('done');
  const exit = done ? slot : group;
  exit.inert = true;
  exit.style.overflow = 'hidden';
  slot.removeAttribute('data-id');
  if (done) {
    const before = next && done.querySelector('[data-id="' + next + '"]');
    done.insertBefore(slot, before || null);
  } else {
    for (const el of group.querySelectorAll('[id]')) el.removeAttribute('id');
    $('list-groups').append(group);
  }
  exit.animate({height:[(done ? height : groupHeight)+'px','0px'],opacity:[1,0]},
    {duration:250,easing:easeOut,fill:'forwards'}).onfinish = () => exit.remove();
}

function resetCompleted() {
  const completed = records.filter(task => task.status === 'done');
  if (!completed.length) return;
  save();
  for (const task of completed) {
    const { status, bottleId } = task.auto ? {status:'active'} : completedDestination(task);
    assignLocation(task, status, bottleId);
  }
  sync();
}

function change(record, status, bottleId = selectedBottle) {
  save();
  assignLocation(record, status, bottleId);
  sync();
}

function remove(record) {
  save();
  records = records.filter(task => task.id !== record.id);
  sync();
}

function clearCompleted() {
  save();
  records = records.filter(task => task.status !== 'done');
  sync();
}

function bottleTasks(id) {
  return records.filter(task => task.status === 'jar' && task.bottleId === id);
}

const BOTTLE_OUTLINE = 'M30 14C30 23 5 23 5 34V88Q5 96 15 96H85Q95 96 95 88V34C95 23 70 23 70 14Z';

function bindBottlePress(item, bottleId) {
  let press;
  let suppressClick = false;
  function endPress(event) {
    if (press?.id !== event.pointerId) return;
    clearTimeout(press.timer);
    clearTimeout(press.sortTimer);
    press = null;
  }
  item.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || inside || held || gesture) return;
    suppressClick = false;
    press = { id: event.pointerId, x: event.clientX, y: event.clientY };
    press.timer = setTimeout(() => {
      if (!item.isConnected || inside || tab !== 'bubble' || held) return;
      suppressClick = true;
    }, 300);
    press.sortTimer = setTimeout(() => {
      if (!item.isConnected || inside || tab !== 'bubble' || held || gesture || deckGesture?.drag) return;
      suppressClick = true;
      startBottleSort(event, bottleId, true);
      press = null;
    }, 500);
  });
  item.addEventListener('pointermove', event => {
    if (press?.id === event.pointerId &&
        Math.hypot(event.clientX - press.x, event.clientY - press.y) >= 8) {
      endPress(event);
    }
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
    item.addEventListener(type, endPress);
  }
  item.addEventListener('click', event => {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.stopImmediatePropagation();
  }, true);
}

// Keep the gradient local to each SVG so hidden views do not affect other bottles.
function miniatureGradient(key) {
  return `<defs><radialGradient id="glass-${key}">
    <stop stop-color="white" stop-opacity=".88"/>
    <stop offset="1" stop-color="white" stop-opacity="0"/>
  </radialGradient></defs>`;
}

function bottleListIcon(color) {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 100 100');
  icon.setAttribute('preserveAspectRatio', 'none');
  icon.setAttribute('aria-hidden', 'true');
  icon.style.color = color;
  icon.innerHTML = '<path d="' + BOTTLE_OUTLINE + '" fill="currentColor" fill-opacity=".15"/>' +
    '<rect x="23" y="5" width="54" height="11" rx="4" fill="currentColor"/>';
  return icon;
}

function deckBottleSvg(contents = '') {
  return '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' +
    '<path d="' + BOTTLE_OUTLINE + '" fill="currentColor" fill-opacity=".12" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"/>' +
    contents +
    '<rect x="23" y="5" width="54" height="11" rx="4" fill="var(--page,#f7f8fb)" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>';
}
$('add-bottle').innerHTML = deckBottleSvg();

function buildDeckButton(bottleId) {
  const item = document.createElement('button');
  item.type = 'button';
  item.className = 'bottle-item';
  item.innerHTML = deckBottleSvg('<g class="mini-notes"></g>' + miniatureGradient('deck-'+bottleId));
  const badge = document.createElement('span');
  badge.className = 'bottle-badge';
  const tag = document.createElement('span');
  tag.className = 'bottle-tag';
  const art = document.createElement('span');
  art.className = 'bottle-art';
  art.append(item.firstElementChild, tag);
  item.append(art, badge);
  item.onclick = () => {
    if (performance.now() < deckClickAfter || inside || held) return;
    open(true, bottleId);
  };
  bindBottlePress(item, bottleId);
  deckButtons.set(bottleId, item);
  return item;
}

const carousel = $('bottle-carousel');
const carouselPages = $('bottle-pages');
const carouselSelection = [null,null];
const carouselButtons = new Map();
function revealCarouselBottle() {
  if (bottleScroll.inert) return;
  const item=deckMap().get(carouselSelection[+mailMode]);
  if (!item) return;
  const rect=item.getBoundingClientRect(), box=bottleScroll.getBoundingClientRect();
  if (rect.left<box.left || rect.right>box.right) {
    bottleScroll.scrollBy({left:rect.left-box.left+(rect.width-box.width)/2,behavior:reduceMotion.matches?'instant':'smooth'});
  }
}
function stepCarousel(step) {
  const pages=deckPages();
  if (pages.length<2 || held || gesture || inside) return;
  const index=pages.findIndex(p=>p.id===carouselSelection[+mailMode]);
  carouselSelection[+mailMode]=pages[(index+step+pages.length)%pages.length].id;
  renderCarousel();
  revealCarouselBottle();
}
function renderCarousel() {
  const pages=deckPages(), n=pages.length;
  const index=Math.max(0,pages.findIndex(p=>p.id===carouselSelection[+mailMode]));
  carouselSelection[+mailMode]=pages[index]?.id ?? null;
  const slots=n>2 ? [-1,0,1] : n===2 ? [-1,0] : [0];
  carousel.dataset.count=slots.length;
  const visible=new Set();
  for (const slot of slots) {
    const page=pages[(index+slot+n)%n];
    const key=page?.id ?? 'empty';
    visible.add(key);
    let button=carouselButtons.get(key);
    if (!button) {
      button=document.createElement('button');
      button.type='button';
      button.innerHTML='<span class="icon" aria-hidden="true">'+(mailMode?mailSvg():deckBottleSvg())+'<span class="bottle-badge"></span></span>';
      button.onclick=()=>{
        if (inside || held || gesture || deckGesture || performance.now()<deckClickAfter) return;
        const step=Number(button.dataset.slot);
        if (step) return stepCarousel(step);
        saveDeckPosition();
        setDeckClosed(!bottleScroll.inert);
        revealCarouselBottle();
      };
      carousel.insertBefore(button,carouselPages);
      carouselButtons.set(key,button);
      if (slot && !reduceMotion.matches) button.animate([{opacity:0},{opacity:.45}],{duration:330});
    }
    // A wrapping neighbor passes behind the selected bottle.
    if (Math.abs(Number(button.dataset.slot)-slot)===2 && !reduceMotion.matches) {
      button.animate([{opacity:.45},{opacity:0,offset:.22},{opacity:0,offset:.68},{opacity:.45}],{duration:360});
    }
    button.dataset.slot=slot;
    button.style.setProperty('--x',(slots.length===1 ? 0 : 27*(slot+1))+'px');
    button.style.color=page?.color || '#428c89';
    const badge=button.querySelector('.bottle-badge');
    badge.style.backgroundColor=button.style.color;
    badge.textContent=bottleScenes.get(key)?.bubbles.length ?? 0;
    button.setAttribute('aria-label',(page?.name || 'Bottle Mail')+', '+badge.textContent);
    button.setAttribute('aria-controls','bottle-scroll');
    if (slot) button.removeAttribute('aria-expanded');
    else button.setAttribute('aria-expanded',String(!bottleScroll.inert));
  }
  for (const [key,button] of carouselButtons) if (!visible.has(key)) {
    button.remove();
    carouselButtons.delete(key);
  }
  const dots=n>1 ? Math.min(n,9) : 0;
  const start=clamp(index-4,0,n-dots);
  while (carouselPages.childElementCount>dots) carouselPages.lastChild.remove();
  for (let i=0;i<dots;i++) {
    if (!carouselPages.children[i]) carouselPages.append(document.createElement('i'));
    carouselPages.children[i].classList.toggle('current',i+start===index);
  }
}
const deckPositionKey = STORAGE_KEY + ':deck-position';
function saveDeckPosition() {
  if (mailMode || !bottleScroll.clientWidth || bottleScroll.inert) return;
  const range = bottleScroll.scrollWidth - bottleScroll.clientWidth;
  const slot = range > 0 ? Math.round(bottleScroll.scrollLeft / range * (bottles.length - 3)) : 0;
  try { localStorage.setItem(deckPositionKey, String(slot)); } catch {}
}
function restoreDeckPosition() {
  let slot;
  try { slot = localStorage.getItem(deckPositionKey); } catch {}
  const range = bottleScroll.scrollWidth - bottleScroll.clientWidth;
  bottleScroll.scrollLeft = slot == null ? range : range * Number(slot) / Math.max(1, bottles.length - 3);
}
bottleScroll.addEventListener('scrollend', saveDeckPosition);
function leaveBubbleView() {
  saveDeckPosition();
  setDeckClosed(true);
  deckProgress = 0;
  bottleBarUntil = 0;
  // Keep the original destination of any unfinished bottle task or edit.
  if (tab !== 'bubble' || editingData() || $('input').value ||
      document.querySelector('dialog[open], .entry-toggle.has-options')) return;
  deckGesture = null;
  carousel.style.removeProperty('transform');
  deckStrip.style.removeProperty('transform');
  deckStrip.style.removeProperty('opacity');
  open(false);
  if (mailMode) switchDeck(false,0);
  zoom = bottlePull = 0;
  bottleFlights = [];
  $('bottle-deck').style.opacity = 1;
}
window.addEventListener('pagehide', leaveBubbleView);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (held) endCanvasDrag();
    leaveBubbleView();
  }
});
function setDeckClosed(closed) {
  bottleScroll.inert = closed;

  carousel.querySelector('[aria-expanded]')?.setAttribute('aria-expanded',String(!closed));
}
setDeckClosed(true);

function syncMiniatures(item,scene,id) {
  // Reconcile miniatures separately from the counter and List.
  const miniatures = item.querySelector('.mini-notes');
  const entries = new Map([...miniatures.children].map(svg => [Number(svg.dataset.id), svg]));
  for (const bubble of scene.bubbles) {
    let svg = entries.get(bubble.id);
    if (svg) entries.delete(bubble.id);
    else {
      svg = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      svg.dataset.id = bubble.id;
      svg.innerHTML = '<circle r="1" fill="currentColor" fill-opacity=".24" stroke="currentColor" stroke-width=".15" stroke-opacity=".4"/>' +
        '<g class="glass-light" fill="url(#glass-deck-' + id + ')" style="animation-delay:-' + bubble.id%9 + 's">' +
        '<circle cx=".39" cy="-.43" r=".43"/><circle cx="-.3" cy=".55" r=".32"/></g>';
      miniatures.append(svg);
    }
    bubble.miniature = svg;
  }
  for (const svg of entries.values()) svg.remove();
}

function renderDeck() {
  const ids = new Set(bottles.map(bottle => bottle.id));
  const firstPaint = !deckButtons.size;
  for (const [id, item] of deckButtons) {
    if (!ids.has(id)) {
      item.remove();
      deckButtons.delete(id);
    }
  }
  for (const [index, bottle] of bottles.entries()) {
    const item = deckButtons.get(bottle.id) ?? buildDeckButton(bottle.id);
    const scene = bottleScenes.get(bottle.id);
    item.setAttribute('aria-label', bottle.name + (isJapanese() ? '、タスク' + scene.bubbles.length + '件' : ', ' + scene.bubbles.length + ' tasks'));
    item.style.color = bottle.color;
    item.querySelector('.bottle-tag').textContent = bottle.name;
    const badge = item.querySelector('.bottle-badge');
    badge.textContent = scene.bubbles.length;
    badge.style.backgroundColor = bottle.color;
    if (bottleTrack.children[index] !== item) {
      bottleTrack.insertBefore(item, bottleTrack.children[index] ?? null);
    }

    syncMiniatures(item,scene,bottle.id);
  }
  renderMailDeck();
  renderCarousel();
  if (firstPaint && !mailMode) restoreDeckPosition();
}

// iOS pans the visual viewport independently of the fixed layout viewport.
function editorViewport() {
  if (appWindow === window || appWindow.innerWidth > appWindow.innerHeight) return window.visualViewport;
  const view = appWindow.visualViewport;
  if (!view) return window.visualViewport;
  const top = window.frameElement.getBoundingClientRect().top;
  const offsetTop = Math.max(0,view.offsetTop-top);
  return {offsetTop,height:Math.min(innerHeight-offsetTop,view.height+view.offsetTop-top-offsetTop)};
}
let editorScroll = null;
let viewportFrame = 0;
function fitEntrySheet(sheet) {
  const height = editorViewport()?.height ?? innerHeight;
  const keyboard = Math.max(innerHeight, document.documentElement.clientHeight) - height > 90;
  const restoring = !keyboard && sheet.classList.contains('keyboard');
  sheet.classList.toggle('keyboard', keyboard);
  sheet.classList.toggle('short', keyboard && height < 288);
  if (restoring && sheet.open) sizeEntryMemo(sheet.querySelector('textarea'));
}
function updateEditorViewport() {
  // Fixed layers use the CSS viewport unless a keyboard actually obscures it.
  const style = document.documentElement.style;
  const viewport = editorViewport();
  const covered = viewport ? document.documentElement.clientHeight - viewport.height : 0;
  if (covered > 90 && viewport.height > 0) {
    // Keep the backdrop full-screen and center only the form in the visible area.
    const top = clamp(viewport.offsetTop, 0, covered);
    const bottom = covered - top;
    style.setProperty('--keyboard-top', top + 'px');
    style.setProperty('--keyboard-bottom', bottom + 'px');
    style.setProperty('--view-height', viewport.height + 'px');
  } else {
    if (!$('memo-sheet').open) releaseMemoLayout();
    style.removeProperty('--keyboard-top');
    style.removeProperty('--keyboard-bottom');
    style.removeProperty('--view-height');
  }
  const sheet = document.querySelector('.entry-sheet[open]:not(.dismissing,.memo-sheet)');
  if (sheet && sheet.id !== 'settings') fitEntrySheet(sheet);
}
function scheduleEditorViewport() {
  cancelAnimationFrame(viewportFrame);
  viewportFrame = requestAnimationFrame(updateEditorViewport);
}
appWindow.visualViewport?.addEventListener('resize', scheduleEditorViewport);
appWindow.visualViewport?.addEventListener('scroll', scheduleEditorViewport);
window.addEventListener('resize', scheduleEditorViewport);
window.addEventListener('pageshow', scheduleEditorViewport);

const easeOut = 'cubic-bezier(.22,.68,.26,1)';
const editorMotions = new WeakMap();
// Closing is visual only: schedules can use the already committed data.
function editingData() {
  return mailEditor.open || [taskEdit, $('bottle-modal')].some(overlay => !overlay.hidden && !editorMotions.get(overlay)?.after);
}
function finishPendingClose(overlay) {
  const running = editorMotions.get(overlay);
  if (!running?.after) return;
  running.slide.onfinish = null;
  running.slide.cancel();
  running.shade.cancel();
  running.children?.forEach(animation => animation.cancel());
  editorMotions.delete(overlay);
  overlay.querySelector('form').inert = false;
  running.after();
}
function slideEditor(overlay, closing, after) {
  if (overlay === taskEdit && editingTask?.bubbleOrigin) {
    return animateBubbleEditor(overlay, editingTask.bubbleOrigin, closing, after, editingTask.deletedId != null);
  }
  const form = overlay.querySelector('form');
  if (overlay.id === 'bulk-modal' || form.classList.contains('bubble-editor') ||
      reduceMotion.matches || !form.animate) return false;
  const current = getComputedStyle(form).transform;
  const shade = getComputedStyle(overlay);
  const tint = {backgroundColor:shade.backgroundColor, backdropFilter:shade.backdropFilter};
  const clear = {backgroundColor:'transparent', backdropFilter:'blur(0px)'};
  // Centered editors travel from the viewport bottom to their existing grid position.
  const down = 'translateY(calc(50% + var(--view-height, 100dvh) / 2))';
  const timing = {duration:closing ? 250 : 280, easing:easeOut};
  const running = editorMotions.get(overlay);
  if (running) {
    running.slide.onfinish = null;
    running.slide.cancel();
    running.shade.cancel();
  }
  const slide = form.animate({transform:closing ? [current,down] : [down,'translateY(0)']},timing);
  const fade = overlay.animate(closing ? [tint,clear] : [clear,tint],timing);
  editorMotions.set(overlay,{slide,shade:fade,after});
  if (closing) form.inert = true;
  slide.onfinish = () => {
    editorMotions.delete(overlay);
    form.inert = false;
    after?.();
  };
  return true;
}
function openEditor(overlay, focus) {
  editorScroll ??= window.scrollY;
  updateEditorViewport();
  overlay.hidden = false;
  overlay.querySelector('form').scrollTop = 0;
  focus.focus({ preventScroll: true });
  slideEditor(overlay, false);
}

function hideEditor(overlay) {
  overlay.hidden = true;
  if (document.querySelector('.overlay:not([hidden])')) return;
  const top = editorScroll;
  editorScroll = null;
  if (top !== null) window.scrollTo(0, top);
  scheduleEditorViewport();
}

const bottleForm = $('bottle-form');
const bottleNameInput = $('bottle-name');
const taskForm = $('task-edit-form');

function beginEditor(form, existing, write) {
  const undo = form.querySelector('.editor-undo');
  undo.hidden = !existing;
  undo.disabled = true;
  form.querySelector('.bottle-actions .primary').hidden = existing;
  if (existing) editSession = {form, undo, write, steps:[], parent:editSession, timer:null};
}

function flushEditor(form) {
  const session = editSession;
  if (!session || session.form !== form) return;
  clearTimeout(session.timer);
  session.timer = null;
  session.write();
  session.undo.disabled = !session.steps.length;
}

function endEditor(form) {
  const session = editSession;
  if (!session || session.form !== form) return;
  clearTimeout(session.timer);
  editSession = session.parent;
  const first = session.steps[0];
  if (!first) return;
  if (first.archiveUndo ? first.archiveUndo.task.name === editingTask.task.name :
      JSON.stringify([records,bottles]) === JSON.stringify([first.records,first.bottles])) return;
  rememberChange(first);
  updateUndoButton();
  persist();
}

function undoEdit(form) {
  const session = editSession;
  if (session?.form !== form) return;
  flushEditor(form);
  const previous = session.steps.pop();
  if (!previous) return;
  session.undo.disabled = !session.steps.length;
  if (previous.archiveUndo) {
    const name = previous.archiveUndo.task.name;
    taskName.value = name;
    writeArchivedName(editingTask,name);
    return;
  }
  ({records,bottles,mails} = previous);
  if (form === bottleForm) {
    const bottle = bottles.find(item => item.id === editingBottle);
    bottleNameInput.value = bottle.name;
    bottleForm.elements['bottle-color'].value = bottle.color;
    if (!$('bottle-tasks').hidden) renderBottleTasks();
  } else {
    editingTask.task = records.find(task => task.id === editingTask.task.id);
    fillTaskFields(editingTask.task,editingTask.day);
  }
  sync();
}

for (const form of [taskForm,bottleForm]) {
  const undo = form.querySelector('.editor-undo');
  undo.innerHTML = undoIcon;
  undo.onclick = () => undoEdit(form);
  const textField = el => el.matches('textarea, input:not([type]), input[type=text]');
  function queueText(event) {
    const session = editSession;
    if (session?.form !== form || !textField(event.target)) return;
    clearTimeout(session.timer);
    session.timer = null;
    session.undo.disabled = false;
    if (!event.isComposing) session.timer = setTimeout(()=>flushEditor(form),500);
  }
  form.addEventListener('input',queueText);
  form.addEventListener('compositionend',queueText);
  form.addEventListener('change',event=>{
    if (!textField(event.target)) flushEditor(form);
  });
  // Commit typing as its own step before another control changes value.
  form.addEventListener('focusout',event=>{
    if (editSession?.timer && textField(event.target)) flushEditor(form);
  });
}
function flushOpenEditor() {
  if (editSession) flushEditor(editSession.form);
}
window.addEventListener('pagehide',flushOpenEditor);
document.addEventListener('visibilitychange',()=>{
  if (document.hidden) flushOpenEditor();
});

const bottleDeleteChoices = $('bottle-delete-actions');
const bottleEditorFields = $('bottle-editor-fields');
const bottleDeleteButton = $('delete-bottle');
bottleDeleteButton.insertAdjacentHTML('afterbegin', trashIcon);

function showBottleDeleteChoices(show) {
  bottleDeleteChoices.hidden = !show;
  bottleEditorFields.hidden = show;
  $('bottle-title').textContent = show ? tr('Delete Bottle')
    : editingBottle === null ? tr('New Bottle') : tr('Edit Bottle');
}
$('delete-bottle-contents').insertAdjacentHTML('afterbegin', trashIcon);
function addSwatches(type) {
  for (const [label, color] of [...BOTTLE_COLORS.slice(1), BOTTLE_COLORS[0]]) {
    const choice = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = type + '-color';
    radio.value = color;
    radio.setAttribute('aria-label', label);
    radio.style.setProperty('--swatch', color);
    const check = document.createElement('span');
    check.className = 'swatch-check';
    check.setAttribute('aria-hidden', 'true');
    choice.append(radio, check);
    $(type + '-colors').append(choice);
  }
}
addSwatches('bottle');
addSwatches('task');

function showBottleEditor(bottle, trigger, {deleting = false, bubbleTasks = false} = {}) {
  finishPendingClose($('bottle-modal'));
  bottleForm.classList.toggle('bubble-editor', bubbleTasks);
  $('bottle-details').hidden = bubbleTasks;
  bottleForm.querySelector('.bottle-tasks-heading').hidden = bubbleTasks;
  bottleForm.querySelector('.bottle-actions').hidden = bubbleTasks;
  editingBottle = bottle?.id ?? null;
  bottleDeleteButton.hidden = !bottle;
  showBottleDeleteChoices(deleting);
  if (bubbleTasks) $('bottle-title').textContent = tr('Edit Tasks');
  bottleEditorTrigger = trigger;
  $('bottle-name').value = bottle?.name ?? '';
  for (const radio of bottleForm.elements['bottle-color']) {
    radio.checked = radio.value === (bottle?.color ?? DEFAULT_BOTTLE.color);
  }
  $('bottle-tasks').hidden = !bubbleTasks && (!bottle || tab !== 'bubble');
  $('add-bottle-task').classList.remove('has-options');
  if (!$('bottle-tasks').hidden) {
    renderBottleTasks(0);
    if (bottle) setupTaskEntry($('add-bottle-task'), () => bottle.id, null, () => renderBottleTasks(0));
  }
  beginEditor(bottleForm,Boolean(bottle),saveBottleFields);
  openEditor($('bottle-modal'), bottle || bubbleTasks ? $('cancel-bottle') : bottleNameInput);
  if (bubbleTasks) {
    // The stage freezes behind the editor. Remove the source bubble from that frame.
    if (editBubble) {
      const {x,y,r,shape} = editBubble;
      c.save();
      path(x,y,r+1,shape);
      c.clip();
      c.clearRect(x-2*r,y-2*r,4*r,4*r);
      c.restore();
    }
    animateTaskList(false);
  }
}

const bottleTaskList = $('bottle-task-list');
let taskDrag = null;

function inEditorList(task) {
  return bottleForm.classList.contains('bubble-editor')
    ? task.status === 'active'
    : task.status === 'jar' && task.bottleId === editingBottle;
}

function swipeableEditorRow(face, onDelete) {
  const slot = document.createElement('div');
  slot.className = 'editor-slot';
  const trash = document.createElement('div');
  trash.className = 'trash';
  trash.innerHTML = trashIcon;
  trash.setAttribute('aria-hidden', 'true');
  slot.append(trash, face);
  let press;
  slot.onpointerdown = event => {
    if (taskDrag || !event.isPrimary || event.button !== 0 || event.target.closest('.handle')) return;
    press = {id:event.pointerId, x:event.clientX, y:event.clientY};
    face.style.transition = 'none';
  };
  slot.onpointermove = event => {
    if (press?.id !== event.pointerId) return;
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    if (!press.horizontal) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
      if (-dx <= Math.abs(dy)) {
        press = null;
        return;
      }
      press.horizontal = true;
      slot.setPointerCapture(event.pointerId);
    }
    face.style.transform = 'translateX(' + Math.min(0, dx) + 'px)';
  };
  function finishSwipe(event) {
    if (event.type === 'lostpointercapture' && event.target !== slot) return;
    if (press?.id !== event.pointerId) return;
    const start = press;
    press = null;
    if (!start.horizontal) return;
    face.style.transition = 'transform .18s';
    face.style.transform = '';
    const distance = start.x - event.clientX;
    if (event.type === 'pointerup' && distance >= slot.offsetWidth / 2 &&
        distance > Math.abs(event.clientY - start.y)) {
      onDelete(distance);
    }
  }
  slot.onpointerup = slot.onpointercancel = slot.onlostpointercapture = finishSwipe;
  slot.onpointerleave = () => { if (!press?.horizontal) press = null; };
  return slot;
}

function queueBubbleRemoval(id) {
  if (tab !== 'bubble' || reduceMotion.matches) return;
  const bubble = (inside ? notes : balls).find(b => b.id === id);
  if (!bubble) return;
  const sourceBottle = inside ? selectedBottle : null;
  if (pops.some(b => b.removed && b.id === id && b.sourceBottle === sourceBottle)) return;
  pops.push({...snapshotBurst(bubble,inside), removed:true, sourceBottle, started:null});
}

function removeEditorTask(task) {
  queueBubbleRemoval(task.id);
  remove(task);
}

function renderBottleTasks(scrollTop = bottleTaskList.scrollTop, deletedId, swipeDistance = 0) {
  const exit = deletedId != null && !reduceMotion.matches && bottleForm.classList.contains('bubble-editor')
    ? bottleTaskList.querySelector('[data-id="' + deletedId + '"]') : null;
  const height = exit?.offsetHeight;
  const next = exit?.nextElementSibling?.dataset.id;
  const tasks = records.filter(inEditorList);
  bottleTaskList.replaceChildren();
  tasks.forEach((task, index) => {
    const face = document.createElement('div');
    face.className = 'bottle-task';
    const row = swipeableEditorRow(face, distance => {
      removeEditorTask(task);
      renderBottleTasks(bottleTaskList.scrollTop, task.id, distance);
    });
    row.dataset.id = task.id;
    const dot = document.createElement('span');
    dot.className = 'check';
    dot.style.borderColor = css(taskColor(task, index, tasks.length));
    const name = document.createElement('button');
    name.type = 'button';
    name.className = 'name';
    name.textContent = displayName(task.name);
    name.onclick = () => showTaskEditor(task, name);
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'handle';
    handle.innerHTML = gripIcon;
    handle.setAttribute('aria-label', tr('Reorder ') + task.name);
    handle.onpointerdown = event => {
      if (taskDrag || !event.isPrimary || event.button !== 0) return;
      bottleTaskList.querySelector('.editor-slot[inert]')?.remove();
      event.preventDefault();
      bottleTaskList.setPointerCapture(event.pointerId);
      const offset = event.clientY - row.getBoundingClientRect().top;
      taskDrag = { id: event.pointerId, row, index, tasks, offset, y: event.clientY };
      row.classList.add('sorting');
    };
    face.append(dot, name, handle);
    bottleTaskList.append(row);
  });
  if (exit && height) {
    const endHeight = tasks.length ? 0 : bottleTaskList.offsetHeight;
    exit.inert = true;
    exit.removeAttribute('data-id');
    exit.style.overflow = 'hidden';
    const before = bottleTaskList.querySelector('[data-id="' + next + '"]');
    bottleTaskList.insertBefore(exit,before);
    if (swipeDistance) {
      exit.querySelector('.bottle-task').animate(
        {transform:['translateX(-'+swipeDistance+'px)','translateX(-100%)']},
        {duration:150,easing:easeOut,fill:'forwards'});
    }
    exit.animate([
      {height:height+'px',opacity:1},
      {height:height+'px',opacity:.7,offset:.32},
      {height:endHeight+'px',opacity:0}
    ],{duration:280,easing:easeOut,fill:'forwards'}).onfinish=()=>exit.remove();
  }
  bottleTaskList.scrollTop = scrollTop;
}

function positionBottleTask() {
  const g = taskDrag;
  const row = g.row;
  row.style.transform = '';
  const top = g.y - g.offset;
  const siblings = [...bottleTaskList.children].filter(item => item !== row);
  // Compare against each neighbor's midpoint with the dragged row removed.
  let y = bottleTaskList.getBoundingClientRect().top - bottleTaskList.scrollTop;
  const before = siblings.find(item => {
    const height = item.offsetHeight;
    y += height;
    return top < y - height / 2;
  });
  if (row.nextElementSibling !== (before ?? null)) bottleTaskList.insertBefore(row, before ?? null);
  const bounds = bottleTaskList.getBoundingClientRect();
  const min = bounds.top - bottleTaskList.scrollTop;
  const target = clamp(top, min, min + bottleTaskList.scrollHeight - row.offsetHeight);
  row.style.transform = 'translateY(' + (target - row.getBoundingClientRect().top) + 'px)';
}

function scrollBottleTasks() {
  const g = taskDrag;
  const box = bottleTaskList.getBoundingClientRect();
  const edge = Math.min(40, box.height / 3);
  const speed = g.y < box.top + edge ? g.y - box.top - edge : Math.max(0, g.y - box.bottom + edge);
  const previous = bottleTaskList.scrollTop;
  if (speed) bottleTaskList.scrollTop += clamp(speed / 4, -10, 10);
  if (previous !== bottleTaskList.scrollTop) positionBottleTask();
  g.frame = requestAnimationFrame(scrollBottleTasks);
}

bottleTaskList.onpointermove = event => {
  if (taskDrag?.id !== event.pointerId) return;
  taskDrag.y = event.clientY;
  positionBottleTask();
  if (!taskDrag.frame) taskDrag.frame = requestAnimationFrame(scrollBottleTasks);
};

function endBottleTaskDrag(commit) {
  const g = taskDrag;
  if (!g) return;
  taskDrag = null;
  cancelAnimationFrame(g.frame);
  const to = [...bottleTaskList.children].indexOf(g.row);
  if (commit && to !== g.index) {
    save();
    const [task] = g.tasks.splice(g.index, 1);
    g.tasks.splice(to, 0, task);
    let index = 0;
    // Preserve all slots outside the list being reordered.
    records = records.map(record => inEditorList(record)
      ? g.tasks[index++] : record);
    sync();
  }
  renderBottleTasks();
}

for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  bottleTaskList.addEventListener(type, event => {
    if (taskDrag?.id === event.pointerId && event.target === bottleTaskList) endBottleTaskDrag(type === 'pointerup');
  });
}

let closingList = false;
let listOrigin;
function animateTaskList(closing) {
  if (reduceMotion.matches || !bottleForm.animate) return false;
  if (!closing) listOrigin = editTasks.getBoundingClientRect();
  return listOrigin && animateBubbleEditor($('bottle-modal'), listOrigin, closing, closing ? finishBottleEditor : null);
}

function animateBubbleEditor(overlay, origin, closing, after, deleted = false) {
  const form = overlay.querySelector('form');
  if (reduceMotion.matches || !form.animate) return false;
  const running = editorMotions.get(overlay);
  if (running) {
    running.slide.onfinish = null;
    running.slide.cancel();
    running.shade.cancel();
    running.children.forEach(animation => animation.cancel());
  }
  if (closing && !deleted && overlay === taskEdit) {
    const bubble = (inside ? notes : balls).find(b => b.id === editingTask.task.id);
    if (bubble) origin = taskBubbleOrigin(bubble);
  }
  const rect = form.getBoundingClientRect();
  const dx = origin.left + origin.width/2 - rect.left - rect.width/2;
  const dy = origin.top + origin.height/2 - rect.top - rect.height/2;
  const timing = {duration:deleted ? 180 : overlay === taskEdit ? BUBBLE_MORPH_MS : 600,
    easing:'cubic-bezier(.3,0,.18,1)', direction:closing ? 'reverse' : 'normal'};
  const start = {
    transform:'translate('+dx+'px,'+dy+'px) scale('+(origin.width/rect.width)+','+(origin.height/rect.height)+')',
    borderRadius:'50%', backgroundColor:origin.tint || (preferences.dark ? '#354b66' : '#d7e4f1')
  };
  const style = getComputedStyle(form);
  const slide = form.animate(deleted ? [{opacity:0},{opacity:1}] : [
    start, {transform:'none',borderRadius:style.borderRadius,backgroundColor:style.backgroundColor}
  ],timing);
  const shade = overlay.animate([{backgroundColor:'transparent',backdropFilter:'blur(0px)'},
    {backgroundColor:getComputedStyle(overlay).backgroundColor,backdropFilter:'blur(3px)'}],timing);
  const children = deleted ? [] : Array.from(form.children, child =>
    child.animate([{opacity:0},{opacity:0,offset:.35},{opacity:1}],timing));
  editorMotions.set(overlay,{slide,shade,children,after});
  if (closing) form.inert = true;
  slide.onfinish = () => {
    editorMotions.delete(overlay);
    form.inert = false;
    after?.();
  };
  return true;
}
function closeBottleEditor() {
  if (closingList) return;
  endBottleTaskDrag(false);
  endEditor(bottleForm);
  if (bottleForm.classList.contains('bubble-editor') && animateTaskList(true)) {
    closingList = true;
    bottleForm.inert = true;
    return;
  }
  if (slideEditor($('bottle-modal'), true, finishBottleEditor)) {
    closingList = true;
    return;
  }
  finishBottleEditor();
}
function finishBottleEditor() {
  closingList = false;
  bottleForm.inert = false;
  hideEditor($('bottle-modal'));
  if (bottleEditorTrigger?.isConnected && !bottleEditorTrigger.hidden) bottleEditorTrigger.focus({ preventScroll: true });
  else if (tab === 'list') {
    const button = $('list-groups').querySelector('[data-bottle-id="' + editingBottle + '"] .section-toggle');
    (button ?? $('listtab')).focus({ preventScroll: true });
  }
}

const bottlesHeading = $('bottles-heading');
const bottlesTotal = $('bottles-total');
$('list-add-bottle').onclick = event => showBottleEditor(null, event.currentTarget);
$('add-bottle').onclick = event => {
  if (held || gesture || performance.now()<deckClickAfter) return;
  if (mailMode) openMail();
  else showBottleEditor(null,event.currentTarget);
};
editTasks.onclick = () => {
  if (inside || !editBubble || held || gesture || zoom > .05) return;
  showBottleEditor(null, editTasks, {bubbleTasks:true});
};
editBottle.onclick = event => {
  if (held || gesture || bottleSwipe || bottleSlide || (event.detail && capSwipeMoved)) return;
  if (inside && mailMode) return openMail(selectedBottle);
  const bottle = inside ? bottles.find(b => b.id === selectedBottle) : null;
  if (bottle) showBottleEditor(bottle, event.currentTarget);
};
function saveBottleFields() {
  const bottle = bottles.find(item => item.id === editingBottle);
  if (!bottle) return;
  const name = bottleNameInput.value.trim() || DEFAULT_BOTTLE.name;
  const color = bottleForm.elements['bottle-color'].value;
  if (name === bottle.name && color === bottle.color) return;
  save();
  Object.assign(bottle,{name,color});
  sync();
}
function cancelBottleEditor() {
  flushEditor(bottleForm);
  closeBottleEditor();
}
$('cancel-bottle').onclick = cancelBottleEditor;
bottleForm.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (!bottleDeleteChoices.hidden) cancelBottleDelete();
  else cancelBottleEditor();
});
bottleForm.onsubmit = event => {
  event.preventDefault();
  if (!bottleDeleteChoices.hidden) return;
  if (editingBottle !== null || bottleForm.classList.contains('bubble-editor')) return cancelBottleEditor();
  const name = bottleNameInput.value.trim() || DEFAULT_BOTTLE.name;
  const color = bottleForm.elements['bottle-color'].value;
  save();
  const id = nextBottleId++;
  bottles.push({ id, name, color });
  collapsed.add('jar-' + id);
  sync();
  bottleScroll.scrollLeft = bottleScroll.scrollWidth;
  closeBottleEditor();
};

function deleteEditedBottle(deleteContents) {
  const bottle = bottles.find(item => item.id === editingBottle);
  if (!bottle) return;
  save();
  const tasks = bottleTasks(bottle.id);
  bottles = bottles.filter(item => item !== bottle);
  if (tasks.length) {
    const ids = new Set(tasks.map(task => task.id));
    records = records.filter(task => !ids.has(task.id));
    if (!deleteContents) {
      tasks.forEach(task => assignLocation(task, 'active'));
      records.push(...tasks);
    }
  }
  if (selectedBottle === bottle.id) {
    selectedBottle = bottles[0]?.id ?? null;
    open(false);
  }
  sync();
  closeBottleEditor();
}

bottleDeleteButton.onclick = () => {
  if (editingBottle === null) return;
  flushEditor(bottleForm);
  showBottleDeleteChoices(true);
  $('cancel-bottle').focus();
};
function cancelBottleDelete() {
  showBottleDeleteChoices(false);
  bottleDeleteButton.focus();
}
$('delete-bottle-return').onclick = () => deleteEditedBottle(false);
$('delete-bottle-contents').onclick = () => deleteEditedBottle(true);
$('back-bottle-delete').onclick = cancelBottleDelete;


let editingTask = null;
let suppressTaskTap = null;
const taskEdit = $('task-edit-modal');
const taskName = $('task-edit-name');
// Clone the pristine edit fields before any task is loaded into the editor.
const optionTemplate = $('task-options').cloneNode(true);
function dueLabel(day) {
  return day ? uiDate(calendarHistory.date(day), 'short') : '';
}
function bindTaskOptions(form) {
  const field = key => form.querySelector('[data-field="' + key + '"]');
  const taskMemo = field('task-edit-memo');
  const memoButton = form.querySelector('.memo-open');
  memoButton.onclick = () => openMemoSheet(taskMemo, memoButton);
  // A long touch can suppress the native click. Accept the same release
  // as a tap, while keeping vertical scrolling and keyboard activation.
  bindTouchTap(memoButton, true);
  const taskRepeat = field('task-edit-repeat');
  const interval = field('repeat-days');
  function refreshRepeat() {
    interval.disabled = taskRepeat.value !== 'custom';
    field('repeat-interval').hidden = interval.disabled;
  }
  taskRepeat.onchange = refreshRepeat;
  const taskColors = form.elements['task-color'];
  const dueDate = field('due-date');
  const remindDays = field('remind-days');
  function refreshDueField() {
    const summary = field('due-summary');
    if (summary) summary.textContent = dueLabel(dueDate.value) || tr('None');
    else remindDays.closest('.due-control').hidden = !dueDate.value;
    field('due-value').textContent = dueDate.value ? uiDate(calendarHistory.date(dueDate.value), 'detail') : tr('None');
    field('remind-summary').textContent = remindDays.selectedOptions[0].text.replace(/ before$/, '');
    field('clear-due').hidden = !dueDate.value;
    remindDays.disabled = !dueDate.value;
  }
  dueDate.oninput = dueDate.onchange = refreshDueField;
  remindDays.onchange = refreshDueField;
  field('task-due').ontoggle = event => {
    if (!event.currentTarget.open || !form.offsetHeight) return;
    const room = event.currentTarget.getBoundingClientRect().top - form.getBoundingClientRect().top;
    form.scrollTop += Math.max(0, Math.min(room, form.scrollHeight - form.clientHeight - form.scrollTop));
  };
  field('clear-due').onclick = () => {
    dueDate.value = '';
    remindDays.value = '7';
    refreshDueField();
    dueDate.dispatchEvent(new Event('change',{bubbles:true}));
    dueDate.focus();
  };
  refreshRepeat();
  refreshDueField();
  function values() {
    const due = dueDate.value || undefined;
    return {
      memo:taskMemo.value.trim() ? taskMemo.value : '',
      color:taskColors.value || undefined,
      auto:taskRepeat.value !== 'none',
      repeatDays:taskRepeat.value === 'custom' ? interval.valueAsNumber : undefined,
      dueDate:due,
      remindDays:!due ? undefined : remindDays.value === 'none' ? null : Number(remindDays.value),
    };
  }
  return {interval, refreshRepeat, taskMemo, taskRepeat, taskColors, dueDate, remindDays, refreshDueField, values};
}

function setRepeatSwitch(button, enabled) {
  button.classList.toggle('on', Boolean(enabled));
  button.setAttribute('aria-checked', String(Boolean(enabled)));
}
const editOptions = bindTaskOptions($('task-edit-form'));
const {taskMemo, taskRepeat, taskColors, dueDate, remindDays, refreshDueField} = editOptions;
function taskColor(task, index, count) {
  return task.color ? task.color.slice(1).match(/../g).map(pair => parseInt(pair, 16)) : color(index, count);
}

function editCalendarTask(day, item, source) {
  const task = item.archived ? item : records.find(t => t.id === item.id && t.status === 'done');
  if (!task) return;
  showTaskEditor(task, source, day);
}

// IndexedDB writes must finish in order, including a rapid Undo or close.
function writeArchivedName(editor,name) {
  editor.task.name = name;
  editor.retryWrite = false;
  editor.writes = (editor.writes || Promise.resolve()).then(async()=>{
    try {
      await calendarHistory.editCompleted(editor.day,editor.task.id,name);
      editor.retryWrite = false;
      calendar.refresh();
      return true;
    } catch {
      editor.retryWrite = true;
      window.alert(tr('Could not save changes. Please try again.'));
      return false;
    }
  });
}
function saveArchivedName(name) {
  const editor = editingTask;
  if (editor.task.name === name) {
    if (editor.retryWrite) writeArchivedName(editor,name);
    return;
  }
  const snapshot = taskSnapshot();
  const task = structuredClone(editor.task);
  delete task.archived;
  snapshot.archiveUndo = {day:editor.day,task};
  rememberChange(snapshot);
  writeArchivedName(editor,name);
}

async function updateArchivedTask(name, restore = false, editor = editingTask) {
  const session = editor === editingTask ? editSession : null;
  if (session) {
    flushEditor(taskForm);
    taskEdit.inert = true;
    if (await editor.writes === false) {
      taskEdit.inert = false;
      return;
    }
  }
  const {day, task} = editor;
  const surface = editor === editingTask ? taskEdit : root;
  const {id, completedAt} = task;
  const schedule = {dueDate:task.dueDate, remindDays:task.remindDays, reminded:task.reminded, remindedDay:task.remindedDay};
  const before = {id, completedAt, completedDay:day, name:task.name, memo:task.memo, ...schedule};
  const snapshot = session?.steps[0] ?? structuredClone({records, bottles, mails, archiveUndo:{day, task:before}});
  const nextHistory = [...history, snapshot].slice(-100);
  const nextRecords = records.slice();
  if (restore) {
    const index = records.findIndex(item => item.id === id);
    if (index < 0 && !mails.some(m=>m.items.some(item=>item.id===id))) nextRecords.unshift({id, name:task.name, memo:task.memo ?? '', status:'active', auto:false, ...schedule});
    else if (records[index]?.status === 'done') {
      const copy = {...records[index]};
      const destination = completedDestination(copy);
      assignLocation(copy, destination.status, destination.bottleId);
      nextRecords[index] = copy;
    }
  }
  surface.inert = true;
  try {
    // Save the restored task before removing its only archived copy.
    if (!persist({records:nextRecords, history:nextHistory})) throw new Error('Storage unavailable');
    await calendarHistory.editCompleted(day, id, name);
    history = nextHistory;
    records = nextRecords;
    sync(false);
    if (session) session.steps.length = 0;
    if (editor === editingTask) closeTaskEditor();
  } catch {
    persist();
    window.alert(tr('Could not save changes. Please try again.'));
  } finally {
    surface.inert = false;
  }
}

function showTaskEditor(task, source, day = null, bubbleOrigin = null) {
  if (taskDrag) return;
  finishPendingClose(taskEdit);
  finishPendingClose($('bottle-modal'));
  flushEditor(bottleForm);
  const inBottle = !$('bottle-modal').hidden;
  if (inBottle) $('bottle-modal').inert = true;
  $('task-edit-title').textContent = task ? tr('Edit Task') : tr('Add Task');
  deleteTaskEdit.hidden = !task;
  $('restore-task-edit').hidden = !task?.archived;
  editingTask = { task, source, inBottle, day, bubbleOrigin };
  $('task-colors').closest('fieldset').hidden = Boolean(day);
  if (day) $('task-edit-title').textContent = task.archived ? tr('Edit History') : tr('Edit Completed Task');
  fillTaskFields(task,day);
  beginEditor(taskForm,Boolean(task),saveTaskFields);
  openEditor(taskEdit, task ? $('cancel-task-edit') : taskName);
}

function fillTaskFields(task,day) {
  taskName.value = task?.name ?? '';
  taskMemo.value = task?.memo ?? '';
  taskRepeat.value = !task?.auto ? 'none' : task.repeatDays > 1 ? 'custom' : 'daily';
  editOptions.interval.value = task?.repeatDays || 2;
  editOptions.refreshRepeat();
  $('task-due').hidden = Boolean(day);
  $('task-due').open = false;
  dueDate.value = task?.dueDate || '';
  remindDays.value = task?.remindDays === null ? 'none' : String(task?.remindDays ?? 7);
  refreshDueField();
  $('task-memo-field').hidden = Boolean(task?.archived);
  $('task-repeat-field').hidden = Boolean(day);
  $('task-edit-form').classList.toggle('calendar-edit', Boolean(day));
  for (const radio of taskColors) radio.checked = radio.value === task?.color;
}

function closeTaskEditor() {
  if (!editingTask || taskForm.inert) return;
  endEditor(taskForm);
  if (!slideEditor(taskEdit, true, finishTaskEditor)) finishTaskEditor();
}
function finishTaskEditor() {
  releaseMemoLayout();
  hideEditor(taskEdit);
  const editing = editingTask;
  editingTask = null;
  if (editing?.inBottle) {
    $('bottle-modal').inert = false;
    renderBottleTasks(editing.added ? 0 : bottleTaskList.scrollTop, editing.deletedId);
    const button = bottleTaskList.querySelector('[data-id="' + editing.task?.id + '"] .name');
    (button ?? $('add-bottle-task')).focus({ preventScroll: true });
    return;
  }
  if (editing?.day) {
    const row = $('calendar-completed').querySelector('[data-id="' + editing.task.id + '"]');
    (row ?? $('calendar-days').querySelector('[aria-pressed="true"]'))?.focus({ preventScroll: true });
    return;
  }
  if (editing?.source.isConnected) editing.source.focus({ preventScroll: true });
  else if (editing) document.querySelector('.slot[data-id="' + editing.task.id + '"] .name')?.focus({ preventScroll: true });
}

async function cancelTaskEditor() {
  if (!editingTask || editingTask.closing) return;
  const editor = editingTask;
  // Incomplete required fields retain their last valid value when closing.
  flushEditor(taskForm);
  if (editor.task?.archived) {
    editor.closing = true;
    taskEdit.inert = true;
    const ok = await editor.writes;
    taskEdit.inert = false;
    editor.closing = false;
    if (ok === false) return;
  }
  closeTaskEditor();
}
$('cancel-task-edit').onclick = cancelTaskEditor;

// Only a tap that starts and ends on the backdrop should dismiss an editor.
function bindEditorBackdrop(overlay, dismiss) {
  let startedOutside = false;
  overlay.addEventListener('pointerdown', event => {
    startedOutside = event.target === overlay && event.isPrimary && event.button === 0;
  }, true);
  overlay.addEventListener('pointercancel', () => { startedOutside = false; });
  overlay.addEventListener('click', event => {
    const outside = startedOutside && event.target === overlay;
    startedOutside = false;
    if (outside && !overlay.inert && !overlay.querySelector('form').inert) dismiss();
  });
}
bindEditorBackdrop(taskEdit, () => {
  if (editingTask?.task) cancelTaskEditor();
});
bindEditorBackdrop($('bottle-modal'), () => {
  if (!bottleDeleteChoices.hidden) cancelBottleDelete();
  else if (editingBottle !== null || bottleForm.classList.contains('bubble-editor')) cancelBottleEditor();
});
$('restore-task-edit').onclick = () => {
  if (editingTask?.task?.archived) return updateArchivedTask(null, true);
};
const deleteTaskEdit = $('delete-task-edit');
deleteTaskEdit.innerHTML = trashIcon;
deleteTaskEdit.onclick = () => deleteEditedTask(editingTask);
function deleteEditedTask(editor) {
  if (!editor?.task) return;
  const {task, day} = editor;
  if (day) {
    const archived = task.archived;
    if (!archived && !records.some(t => t.id === task.id && t.status === 'done')) return;
    if (!confirm(archived ? tr('Delete this task from the selected day?') : tr('Delete this task from Completed and Calendar?'))) return;
    if (archived) return updateArchivedTask(null, false, editor);
  }
  editor.deletedId = task.id;
  removeEditorTask(task);
  if (editor === editingTask) closeTaskEditor();
}
$('task-edit-form').addEventListener('keydown', event => {
  if (event.key === 'Escape') cancelTaskEditor();
});
$('task-edit-form').onsubmit = event => {
  event.preventDefault();
  if (!editingTask) return;
  if (editingTask.task) return cancelTaskEditor();
  if (!taskName.value.trim()) return taskName.focus();
  saveTaskFields();
  closeTaskEditor();
  checkReminders();
};

function saveTaskFields() {
  if (!editingTask) return;
  const name = taskName.value.trim() || editingTask.task?.name;
  if (editingTask.task?.archived) return saveArchivedName(name);
  const fields = editOptions.values();
  const {memo, dueDate:due, remindDays:days} = fields;
  const keepRepeat = editingTask.day || !editOptions.interval.validity.valid;
  const auto = keepRepeat
    ? Boolean(editingTask.task?.auto) : fields.auto;
  const changedDue = !editingTask.day && dueDate.validity.valid && (editingTask.task?.dueDate !== due ||
    (due && editingTask.task?.remindDays !== days));
  const schedule = changedDue ? {dueDate:due, remindDays:days, reminded:false, remindedDay:undefined} : {};
  const repeatDays = keepRepeat || (!auto && !editingTask.task?.auto)
    ? editingTask.task?.repeatDays : fields.repeatDays;
  const selectedColor = editingTask.day ? editingTask.task.color : fields.color;
  if (!editingTask.task) {
    editingTask.task = addTask(name, editingBottle, selectedColor, memo, auto, {...schedule,repeatDays});
    editingTask.added = true;
  } else if (changedDue || editingTask.task.repeatDays !== repeatDays || editingTask.task.name !== name || editingTask.task.color !== selectedColor ||
             (editingTask.task.memo ?? '') !== memo || Boolean(editingTask.task.auto) !== auto) {
    save();
    const task = editingTask.task;
    if (task.status === 'jar' && repeatDays && (!task.repeatStart || !task.auto)) task.repeatStart = dateKey(generationMinute);
    Object.assign(task, { name, color: selectedColor, memo, auto, repeatDays, ...schedule });
    if (task.status === 'waiting' && (!auto || repeatDate(task) <= lastDate)) assignLocation(task,'active');
    sync();
  }
}

const generationTime = $('generation-time');

function showGenerationTime() {
  const hour = String(Math.floor(generationMinute / 60)).padStart(2, '0');
  const minute = String(generationMinute % 60).padStart(2, '0');
  generationTime.value = hour + ':' + minute;
  $('reset-clock-value').textContent = generationTime.value;
}

generationTime.addEventListener('input', () => {
  if (generationTime.value) $('reset-clock-value').textContent = generationTime.value;
});
generationTime.addEventListener('change', () => {
  if (!generationTime.value || !generationTime.validity.valid) {
    showGenerationTime();
    return;
  }
  const [hour, minute] = generationTime.value.split(':').map(Number);
  const nextMinute = hour * 60 + minute;
  if (nextMinute === generationMinute) return;

  generationMinute = nextMinute;
  showGenerationTime();
  // Reschedule the next reset without moving the open Calendar report.
  lastDate = dateKey(generationMinute);
  scheduleRevision++;
  persist();
  scheduleResetBadge();
  calendar.refresh();
});
showGenerationTime();

function currentCycle() {
  return calendarHistory.cycle(lastDate, generationMinute, scheduleRevision, reportDay);
}

const calendar = createCalendar(() => calendarHistory.byDay(records,reportDay), editCalendarTask, (day, task, row) =>
  swipeableEditorRow(row, () => deleteEditedTask({day, task})));

let resetInFlight = false;
let retryAfter = 0;
async function checkGeneration() {
  calendar.clock();
  const today = dateKey(generationMinute);
  const reset=today>lastDate;
  if (resetInFlight || root.inert || (!reset && !mails.some(m=>m.day<=today)) || Date.now() < retryAfter || selecting || gesture ||
      held || editingData() || document.querySelector('.entry-sheet[open]')) return false;

  const cycle = currentCycle();
  const days = calendarHistory.byDay(records,reportDay);
  const wasInert = root.inert;
  resetInFlight = true;
  root.inert = true;
  try {
    // Keep the original task state durable until the history transaction commits.
    // Both steps can be retried using the same cycle ID after a reload.
    if (reset) await calendarHistory.commit(cycle, days);
    const {next,pending,nextId,changed,sourceBottle,reminderMoves,arrived,due} =
      planDelivery(today,calendarHistory.key(new Date()),reset);
    const nextHistory=history.slice();
    if (changed) nextHistory.push(taskSnapshot(sourceBottle));
    const updated = {
      records:next, mails:pending, uid:nextId, history:nextHistory.slice(-100),
      lastDate:reset?today:lastDate, reportDay:reset?today:reportDay,
    };
    if (!persist(updated)) throw new Error('Reset state could not be saved');
    ({records,mails,uid,history,lastDate,reportDay}=updated);
    retryAfter=0;
    sync(false,reminderMoves);
    if (due.length) queueMailArrival(arrived.map(t=>t.id));
    return true;
  } catch (error) {
    retryAfter = Date.now() + 30000;
    console.error('Reset postponed. Completed tasks were kept.', error);
    return false;
  } finally {
    root.inert = wasInert;
    resetInFlight = false;
  }
}
function bubbleColor(task, index, count) {
  if (preferences.colorMode === 'single') {
    return preferences.tint.slice(1).match(/../g).map(pair => parseInt(pair, 16));
  }
  let rgb;
  if (task.status === 'jar' || preferences.size === 'equal') rgb = taskColor(task, index, count);
  else if (index >= 5) rgb = palette[palette.length-1];
  else if (task.color) rgb = taskColor(task, index, count);
  else rgb = palette[index];
  const mid = (Math.max(...rgb) + Math.min(...rgb)) / 2;
  return rgb.map(c => clamp(Math.round(mid + (c - mid) * 1.34), 0, 255));
}

function reconcileBubbles(previous, tasks, note) {
  const byId = new Map(previous.map(bubble => [bubble.id, bubble]));
  return tasks.map((task, index) => {
    const bubble = byId.get(task.id) ?? {
      id: task.id, name: task.name,
      x: note ? 7 + Math.random()*86 : Math.random()*w,
      y: note ? 31 + Math.random()*63 : Math.random()*h,
      r: 0, col: null, shape: Array(48).fill(1), fresh: true,
    };
    bubble.name = task.name;
    bubble.due = dueLabel(task.dueDate);
    bubble.target = bubbleColor(task, index, tasks.length);
    bubble.col ??= bubble.target.slice();
    return bubble;
  });
}

// Use the outer Bubble scene even when a bottle, List or Calendar is open.
// Only project the count in the background. History and tasks still commit
// together on resume, even if the OS freezes the page during the cutoff.
let badgeTimers = [];
let badgeWrite = Promise.resolve();
function scheduleResetBadge() {
  badgeTimers.forEach(clearTimeout);
  if (typeof appWindow.navigator.setAppBadge !== 'function') return;
  const due = new Date(lastDate + 'T00:00:00');
  due.setDate(due.getDate()+1);
  due.setHours(0,generationMinute,0,0);
  const midnight = new Date();
  midnight.setHours(24,0,0,0);
  const resetDay = calendarHistory.key(due);
  const times = [...new Set([due.getTime(),midnight.getTime()])].sort((a,b)=>a-b);
  const projections = times.map(at=>{
    const day = calendarHistory.key(new Date(at));
    const projected=at>=due.getTime()?planDelivery(resetDay,day).next:records;
    const count = projected.filter(task => task.status === 'active' ||
      (task.status === 'jar' && reminderReady(task,day))).length;
    return {at,count};
  });
  badgeTimers = projections.map(({at,count})=>setTimeout(() => {
    if (document.hidden && Date.now() >= at) syncBadge(count);
  }, Math.max(0,at-Date.now())));
  if ('PeriodicSyncManager' in window && 'caches' in window) {
    badgeWrite = badgeWrite.then(async () => {
      const cache = await caches.open('poptask-reset:' + new URL('./',location.href).href);
      await cache.put('./reset-badge', new Response(JSON.stringify(projections)));
    }).catch(() => {});
  }
}

let badgeBusy = false;
let badgeCount = 0;
let badgePending = false;
async function syncBadge(count = balls.length) {
  badgeCount = count;
  if (typeof appWindow.navigator.setAppBadge !== 'function') return;
  badgePending = true;
  if (badgeBusy) return;
  badgeBusy = true;
  try {
    while (badgePending) {
      badgePending = false;
      try {
        if (!badgeCount && typeof appWindow.navigator.clearAppBadge === 'function') {
          await appWindow.navigator.clearAppBadge();
        } else {
          await appWindow.navigator.setAppBadge(badgeCount);
        }
      } catch {
        // Badging can be restricted by the OS. Retry on the next sync.
      }
    }
  } finally {
    badgeBusy = false;
  }
}

function offerBadgePermission() {
  // Home Screen web apps on iOS require notification permission to show badges.
  if (!appWindow.navigator.standalone || typeof appWindow.navigator.setAppBadge !== 'function' ||
      !appWindow.Notification || appWindow.Notification.permission !== 'default' ||
      typeof appWindow.Notification.requestPermission !== 'function') return;
  const key = STORAGE_KEY + ':badge-declined';
  try { if (localStorage.getItem(key)) return; } catch {}
  const dialog = $('badge-permission');
  if (!dialog.showModal || dialog.open || document.hidden) return;
  $('badge-decline').onclick = () => {
    try { localStorage.setItem(key, '1'); } catch {}
    dialog.close();
  };
  $('badge-enable').onclick = async () => {
    try {
      if (await appWindow.Notification.requestPermission() === 'granted') syncBadge();
    } catch {
      // Permission may be unavailable even on a supported device.
    } finally {
      dialog.close();
    }
  };
  dialog.showModal();
}

let checkedReminderDay;
function sync(write = true, reminderMoves = null) {
  checkedReminderDay = null;
  if (mails.length) {
    const validIds=new Set(records.filter(t=>t.status!=='done'||t.auto).map(t=>t.id));
    for (const m of mails) for (const item of m.items) validIds.add(item.id);
    for (const m of mails) m.ids=m.ids.filter(id=>validIds.has(id));
  }
  const active = [];
  const stored = new Map(bottles.map(bottle => [bottle.id, []]));
  for (const task of records) {
    if (task.status === 'active') active.push(task);
    else if (task.status === 'jar') stored.get(task.bottleId)?.push(task);
  }
  balls = reconcileBubbles(balls, active, false);
  // Keep the old bottle contours until the exit has been animated.
  if (reminderMoves?.size && !reduceMotion.matches) startReminderFlights(reminderMoves);
  syncEditBubble();
  scheduleResetBadge();
  syncBadge();
  const mailDays=new Set(mailMode ? mails.map(m=>m.day) : []);
  for (const id of bottleScenes.keys()) {
    if (!stored.has(id) && !mailDays.has(id)) bottleScenes.delete(id);
  }
  syncMailScenes();
  for (const [id, tasks] of stored) {
    const scene = bottleScenes.get(id) ?? { time: 0, bubbles: [] };
    scene.bubbles = reconcileBubbles(scene.bubbles, tasks, true);
    bottleScenes.set(id, scene);
  }
  notes = bottleScenes.get(selectedBottle)?.bubbles ?? [];
  if (balls.length || !records.some(task => task.status === 'done')) stopCelebration();
  renderDeck();
  render();
  if (write) persist();
  calendar.refresh();
}

function render() {
  const done = records.filter(task => task.status === 'done');
  const total = done.length + balls.length;
  $('count').textContent = done.length + '/' + total;
  $('bar').style.width = (100 * done.length / Math.max(1, total)) + '%';
  updateUndoButton();
  renderList();
}

let selectionScrollY = 0;
let selecting = false;
let listEditing = false;
const listEditButton = $('list-edit');
const listPen = bulkIcon('M15 5l4 4M3 21l4.8-1.2L20.5 7.1a2.83 2.83 0 0 0-4-4L3.9 15.8 3 21Z');
function rowPencil() {
  const icon = document.createElement('span');
  icon.className = 'row-pencil';
  icon.innerHTML = listPen;
  return icon;
}
function setListEditing(enabled) {
  listEditing = enabled;
  root.classList.toggle('list-editing', enabled);
  listEditButton.setAttribute('aria-pressed', String(enabled));
  listEditButton.setAttribute('aria-label', enabled ? tr('Done editing') : tr('Edit items'));
  listEditButton.innerHTML = enabled ? bulkIcon('m4 12 5 5L20 6') : listPen;
  $('edit-hint').hidden = !enabled;
}
setListEditing(false);
listEditButton.onclick = () => {
  if (selecting || gesture) return;
  setListEditing(!listEditing);
  renderList();
};
const selectedIds = new Set();
const bulkActions = $('bulk-actions');
const bulkModal = $('bulk-modal');
let bulkTrigger;

function bulkIcon(path) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + path + '"/></svg>';
}
const bulkComplete = $('bulk-complete');
const completeIcon = bulkIcon('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12l3 3 7-7');
const restoreIcon = bulkIcon('M3 11a9 9 0 1 1 3 8M3 5v6h6');
$('bulk-move').insertAdjacentHTML('afterbegin', bulkIcon('M4 12h15m-6-6 6 6-6 6M4 6v12'));
$('bulk-repeat').insertAdjacentHTML('afterbegin', bulkIcon('M3 11V9a3 3 0 0 1 3-3h14l-3-3m3 3-3 3M21 13v2a3 3 0 0 1-3 3H4l3-3m-3 3 3 3'));
$('bulk-delete').insertAdjacentHTML('afterbegin', trashIcon);

function updateSelection() {
  const count = selectedIds.size;
  const total = $('list-groups').querySelectorAll('.select-task').length;
  $('select-all').disabled = !total;
  $('select-all').textContent = count && count === total ? tr('Deselect All') : tr('Select All');
  $('selected-count').textContent = isJapanese() ? count + '件選択中' : count + ' selected';
  for (const button of bulkActions.children) button.disabled = !count;
  const done = records.filter(task => selectedIds.has(task.id) && task.status === 'done').length;
  const restore = count > 0 && done === count;
  bulkComplete.disabled = !count || (done > 0 && done < count);
  bulkComplete.dataset.action = restore ? 'restore' : 'complete';
  bulkComplete.innerHTML = restore ? restoreIcon : completeIcon;
  bulkComplete.append(tr(restore ? 'Restore' : 'Complete'));
}

function setSelectionMode(enabled) {
  if (enabled && listEditing) setListEditing(false);
  selecting = enabled;
  selectedIds.clear();
  root.classList.toggle('selecting', enabled);
  $('select-tasks').hidden = enabled;
  for (const node of [$('select-all'), $('selected-count'), $('exit-selection'), bulkActions]) {
    node.hidden = !enabled;
  }
}

function toggleSelection(enabled) {
  if (gesture || selecting === enabled) return;
  if (enabled) selectionScrollY = window.scrollY;
  setSelectionMode(enabled);
  renderList();
  window.scrollTo(0, selectionScrollY);
  $(enabled ? 'exit-selection' : 'select-tasks').focus({ preventScroll: true });
}
$('select-tasks').onclick = () => toggleSelection(true);
$('exit-selection').onclick = () => toggleSelection(false);
$('select-all').onclick = () => {
  const buttons = $('list-groups').querySelectorAll('.select-task');
  const all = selectedIds.size === buttons.length;
  selectedIds.clear();
  for (const button of buttons) {
    if (!all) selectedIds.add(Number(button.parentElement.dataset.id));
    button.setAttribute('aria-pressed', !all);
  }
  updateSelection();
};

function appendListLabel(container, task) {
  const title = document.createElement('span');
  title.className = 'task-title';
  title.textContent = displayName(task.name);
  if (task.status === 'done') {
    title.style.textDecoration = 'line-through';
    title.style.opacity = '.55';
  }
  if (!task.memo?.trim() && !task.dueDate) {
    container.append(title);
    return;
  }
  const label = document.createElement('span');
  label.className = 'task-label';
  label.append(title);
  if (task.dueDate) {
    const date = document.createElement('time');
    date.className = 'task-due';
    date.dateTime = task.dueDate;
    date.textContent = dueLabel(task.dueDate);
    label.append(date);
  }
  if (task.memo?.trim()) {
    const memo = document.createElement('span');
    memo.className = 'task-memo';
    memo.textContent = task.memo;
    label.append(memo);
  }
  container.append(label);
}

function selectionRow(task, slot) {
  const button = document.createElement('button');
  button.className = 'task select-task';
  button.setAttribute('aria-pressed', selectedIds.has(task.id));
  const circle = document.createElement('span');
  circle.className = 'check';
  button.append(circle);
  appendListLabel(button, task);
  button.onclick = () => {
    if (!selectedIds.delete(task.id)) selectedIds.add(task.id);
    button.setAttribute('aria-pressed', selectedIds.has(task.id));
    updateSelection();
  };
  slot.append(button);
  return slot;
}

function closeBulkMenu() {
  if (bulkModal.hidden) return;
  hideEditor(bulkModal);
  root.inert = false;
  bulkTrigger.focus({ preventScroll: true });
}

function applyBulk(action, value) {
  const destination = value === null ? 'active' : 'jar';
  const tasks = records.filter(task => {
    if (!selectedIds.has(task.id)) return false;
    if (action === 'complete') return task.status !== 'done';
    if (action === 'restore') return task.status === 'done';
    if (action === 'repeat') return Boolean(task.auto) !== Boolean(value) ||
      (value && (task.repeatDays || 1) !== value);
    if (action !== 'move') return true;
    return task.status !== destination || (destination === 'jar' && task.bottleId !== value);
  });
  closeBulkMenu();
  if (!tasks.length) return;
  save();
  if (action === 'restore') {
    for (const task of tasks) {
      const {status, bottleId} = completedDestination(task);
      assignLocation(task, status, bottleId);
    }
  } else if (action === 'repeat') {
    for (const task of tasks) {
      if (value && task.status === 'jar' && (!task.auto || !task.repeatStart)) task.repeatStart = dateKey(generationMinute);
      task.auto = Boolean(value);
      if (value) task.repeatDays = value > 1 ? value : undefined;
    }
  } else {
    const affected = new Set(tasks);
    records = records.filter(task => !affected.has(task));
    if (action !== 'delete') {
      for (const task of tasks) {
        assignLocation(task, action === 'move' ? destination : 'done', value);
        records.push(task);
      }
    }
  }
  selectedIds.clear();
  sync();
}

function showBulkMenu(trigger, title, action, choices, message) {
  bulkTrigger = trigger;
  $('bulk-title').textContent = title;
  const options = $('bulk-options');
  options.replaceChildren();
  if (message) {
    const text = document.createElement('p');
    text.textContent = message;
    options.append(text);
  }
  for (const [label, value] of choices) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    if (action === 'delete') button.className = 'danger';
    button.onclick = () => applyBulk(action, value);
    options.append(button);
  }
  if (action === 'repeat') {
    const row = document.createElement('div');
    row.className = 'repeat-options';
    const days = editOptions.interval.cloneNode();
    days.disabled = false;
    days.value = 2;
    days.setAttribute('aria-label',tr('Repeat interval in days'));
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = tr('Save');
    button.onclick = () => {
      if (days.reportValidity()) applyBulk('repeat',days.valueAsNumber);
    };
    days.onkeydown = event => {
      if (event.key === 'Enter') { event.preventDefault(); button.click(); }
    };
    row.append(days,tr('day interval'),button);
    options.append(row);
  }
  root.inert = true;
  openEditor(bulkModal, $('close-bulk'));
}
bulkComplete.onclick = () => {
  if (!bulkComplete.disabled) applyBulk(bulkComplete.dataset.action);
};
$('bulk-move').onclick = event => showBulkMenu(event.currentTarget, tr('Move to'), 'move',
  [[tr('Bubble'), null], ...bottles.map(bottle => [bottle.name, bottle.id])]);
$('bulk-repeat').onclick = event => showBulkMenu(event.currentTarget, tr('Repeat'), 'repeat',
  [[tr('Daily'), 1], [tr('Repeat OFF'), 0]]);
$('bulk-delete').onclick = event => showBulkMenu(event.currentTarget, tr('Delete Tasks'), 'delete',
  [[tr('Delete')]], selectedIds.size === 1 ? tr('Delete the selected task?') : isJapanese() ? '選択した' + selectedIds.size + '件を削除しますか？' : 'Delete ' + selectedIds.size + ' selected tasks?');
$('close-bulk').onclick = closeBulkMenu;
bulkModal.onkeydown = event => { if (event.key === 'Escape') closeBulkMenu(); };

const leavingRows = new Map();
function completeListTask(task, slot) {
  if (task.status === 'done' || leavingRows.has(task.id)) return;
  if (reduceMotion.matches || !slot.animate) return change(task, 'done');
  const section = slot.parentElement;
  const height = slot.getBoundingClientRect().height;
  // Keep only the visual row alive. The new state is saved and undoable immediately.
  const entry = {slot, section:section.id};
  leavingRows.set(task.id, entry);
  slot.inert = true;
  slot.dataset.leavingId = task.id;
  slot.removeAttribute('data-id');
  slot.classList.add('leaving');
  slot.querySelector('.check').textContent = '\u2713';
  change(task, 'done');
  const title = slot.querySelector('.task-title');
  title.animate({backgroundSize:['0% 1.5px','100% 1.5px'],opacity:[1,.55]},
    {duration:150,easing:easeOut,fill:'forwards'});
  const motion = slot.animate({height:[height+'px','0px'],opacity:[1,0]},
    {delay:200,duration:220,easing:easeOut,fill:'both'});
  motion.onfinish = () => {
    if (leavingRows.get(task.id) !== entry) return;
    leavingRows.delete(task.id);
    slot.remove();
    $('done')?.querySelector('[data-id="' + task.id + '"]')?.removeAttribute('hidden');
  };
}
function restoreLeavingRows() {
  if (!leavingRows.size) return;
  const order = new Map(records.map((task,index) => [task.id,index]));
  for (const [id,entry] of leavingRows) {
    const section = $(entry.section);
    const done = $('done')?.querySelector('[data-id="' + id + '"]');
    if (!section || !done || selecting || tab !== 'list') {
      leavingRows.delete(id);
      continue;
    }
    done.hidden = true;
    const next = [...section.children].find(child =>
      child.classList.contains('inline-entry') || order.get(Number(child.dataset.id ?? child.dataset.leavingId)) > order.get(id));
    section.insertBefore(entry.slot,next ?? null);
  }
}
function rememberRows() {
  if (tab !== 'list' || reduceMotion.matches) return null;
  const sizes = new Map();
  for (const row of $('list-groups').querySelectorAll('.slot[data-id]:not([hidden])')) {
    sizes.set(row.parentElement.id + ':' + row.dataset.id, row.getBoundingClientRect().height);
  }
  for (const [id,entry] of leavingRows) {
    sizes.set(entry.section + ':' + id, entry.slot.getBoundingClientRect().height);
  }
  return sizes;
}
function revealRestoredRows(sizes) {
  if (!sizes) return;
  for (const row of $('list-groups').querySelectorAll('.slot[data-id]:not([hidden])')) {
    const before = sizes.get(row.parentElement.id + ':' + row.dataset.id) ?? 0;
    const height = row.offsetHeight;
    if (height <= before) continue;
    row.animate({height:[before+'px',height+'px'],opacity:[before/height,1]},
      {duration:250,easing:easeOut});
  }
}
function renderList() {
  const groups = $('list-groups');
  // Keep per-bottle drafts, including open options, through list rerenders.
  const drafts = new Map([...groups.querySelectorAll('.inline-entry')]
    .map(draft => [draft.closest('.section').id, draft]));
  groups.replaceChildren();
  renderGroup('', 'active', records.filter(task => task.status === 'active'));
  bottlesTotal.textContent = bottles.length;
  if (!selecting || bottles.length) groups.append(bottlesHeading);
  if (bottles.length) {
    const card = document.createElement('div');
    card.className = 'bottle-list';
    groups.append(card);
    for (const bottle of bottles) renderGroup(bottle.name, 'jar', bottleTasks(bottle.id), bottle, card);
  }
  for (const [id, draft] of drafts) {
    $(id)?.querySelector('.inline-entry')?.replaceWith(draft);
  }
  const done = records.filter(task => task.status === 'done');
  if (done.length) renderGroup(tr('Completed'), 'done', done);
  if (selecting) { leavingRows.clear(); return updateSelection(); }
  const waiting = records.filter(t=>t.status==='waiting').sort((a,b)=>repeatDate(a).localeCompare(repeatDate(b)));
  if (waiting.length) {
    const heading=document.createElement('div');
    heading.className='sep';
    heading.textContent=tr('Next repeat');
    groups.append(heading);
    for (const task of waiting) {
      const row=document.createElement('button'), date=document.createElement('small');
      row.className='repeat-wait';
      date.textContent=uiDate(calendarHistory.date(repeatDate(task)),'detail');
      row.append(task.name,date);
      row.onclick=()=>showTaskEditor(task,row);
      groups.append(row);
    }
  }
  restoreLeavingRows();
}

function bindBottleGestures(button, bottle, bar) {
  const background = document.createElement('div');
  background.className = 'trash';
  background.innerHTML = trashIcon;
  bar.before(background);
  button.onpointerdown = event => begin(event, bar, null, null, false, bottle);
  button.setAttribute('aria-description', tr('Long press to edit or swipe left to delete'));
}

function renderGroup(title, status, tasks, bottle, parent = $('list-groups')) {
  const key = bottle ? 'jar-' + bottle.id : status;
  const group = document.createElement('section');
  group.className = 'list-group';
  group.dataset.status = status;
  if (bottle) group.dataset.bottleId = bottle.id;
  const titleBar = document.createElement('div');
  titleBar.className = 'sep';
  const toggle = document.createElement(bottle ? 'button' : 'h2');
  if (bottle) {
    toggle.type = 'button';
    toggle.className = 'section-toggle';
    const label = document.createElement('span');
    label.className = 'bottle-list-name';
    label.textContent = title;
    const count = document.createElement('span');
    count.className = 'bottle-list-count';
    count.textContent = tasks.length;
    const chevron = document.createElement('span');
    chevron.className = 'bottle-list-chevron';
    chevron.setAttribute('aria-hidden', 'true');
    toggle.append(bottleListIcon(bottle.color), label, count, chevron);
    toggle.setAttribute('aria-label', title + (isJapanese() ? '、タスク' + tasks.length + '件' : ', ' + tasks.length + ' tasks'));
  } else {
    toggle.textContent = title;
  }
  const rows = document.createElement('div');
  rows.className = 'section';
  rows.id = key;
  let fold;
  function setExpanded(animate = false) {
    const expanded = !collapsed.has(key);
    toggle.setAttribute('aria-expanded', expanded);
    if (!animate || reduceMotion.matches || !rows.animate) {
      rows.hidden = !expanded;
      return;
    }
    const from = rows.getBoundingClientRect().height;
    const opacity = rows.hidden ? 0 : Number(getComputedStyle(rows).opacity);
    fold?.cancel();
    rows.hidden = false;
    rows.inert = !expanded;
    fold = rows.animate({height:[from+'px',(expanded ? rows.scrollHeight : 0)+'px'],opacity:[opacity,expanded?1:0]},
      {duration:250,easing:easeOut});
    fold.onfinish = () => {
      rows.hidden = !expanded;
      fold = null;
    };
  }
  if (bottle) {
    toggle.setAttribute('aria-controls', key);
    toggle.onclick = () => {
      if (!$('bottle-modal').hidden) return;
      if (collapsed.has(key)) collapsed.delete(key);
      else collapsed.add(key);
      setExpanded(true);
      persist();
    };
    setExpanded();
  }
  if (bottle && !selecting) {
    const bar = document.createElement('div');
    bar.className = 'bottle-row';
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'handle';
    handle.innerHTML = gripIcon;
    handle.setAttribute('aria-label', tr('Reorder bottle: ') + title);
    handle.onpointerdown = event => {
      if (!event.isPrimary || event.button !== 0 || gesture) return;
      event.preventDefault();
      startBottleSort(event, bottle.id, false);
    };
    bar.append(toggle);
    if (listEditing) {
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'bottle-edit-button';
      edit.setAttribute('aria-label', tr('Edit bottle: ') + title);
      edit.append(rowPencil());
      edit.onclick = () => showBottleEditor(bottle, edit);
      bar.append(edit);
    }
    bar.append(handle);
    titleBar.append(bar);
    if (!listEditing) bindBottleGestures(toggle, bottle, bar);
  } else titleBar.append(toggle);
  if (status === 'done' && !selecting) {
    const trash = document.createElement('button');
    trash.type = 'button';
    trash.id = 'clear-completed';
    trash.setAttribute('aria-label', tr('Delete all completed tasks'));
    trash.innerHTML = trashIcon;
    trash.onclick = clearCompleted;
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.id = 'reset-completed';
    reset.setAttribute('aria-label', tr('Restore all completed tasks'));
    reset.innerHTML = resetIcon;
    reset.onclick = resetCompleted;
    titleBar.append(reset, trash);
  }
  for (const [index, task] of tasks.entries()) {
    rows.append(makeTaskRow(task, index, tasks.length));
  }
  if (bottle) rows.append(bottleEntry(bottle));
  if (status !== 'active') group.append(titleBar);
  group.append(rows);
  if (status === 'active') {
    const heading = document.createElement('span');
    heading.className = 'auto-heading';
    heading.textContent = tr('Repeat');
    group.append(heading);
  }
  parent.append(group);
}

function repeatSwitch(task) {
  const toggle = document.createElement('button');
  toggle.className = 'sw';
  toggle.innerHTML = '<i></i>';
  toggle.setAttribute('role', 'switch');
  setRepeatSwitch(toggle, task.auto);
  toggle.setAttribute('aria-label', tr('Repeat') + (task.repeatDays ? ' '+task.repeatDays+' '+tr('day interval') : ''));
  if (task.auto && task.repeatDays) {
    toggle.firstChild.textContent=task.repeatDays;
    if (task.repeatDays >= 1000) toggle.firstChild.style.fontSize='7px';
  }
  let start;
  toggle.onpointerdown = event => {
    start = { x: event.clientX, y: event.clientY, moved: !event.isPrimary };
  };
  toggle.onpointermove = event => {
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) start.moved = true;
  };
  toggle.onpointercancel = () => { start = null; };
  toggle.onclick = event => {
    event.stopPropagation();
    if (gesture || selecting || (event.detail && (!start || start.moved))) return;
    start = null;
    save();
    task.auto = !task.auto;
    if (task.auto && task.status==='jar') task.repeatStart=dateKey(generationMinute);
    sync();
  };
  return toggle;
}

function makeTaskRow(task, index, count) {
  const { status } = task;
  const slot = document.createElement('div');
  slot.className = 'slot';
  slot.dataset.id = task.id;
  if (selecting) return selectionRow(task, slot);
  const background = document.createElement('div');
  background.className = 'trash';
  background.innerHTML = trashIcon;
  const row = document.createElement('div');
  row.className = status === 'done' ? 'task completed' : 'task pending';
  const check = document.createElement('button');
  check.className = 'check';
  check.style.borderColor = css(taskColor(task, index, count));
  check.setAttribute('aria-label', tr('Complete'));
  const name = document.createElement('button');
  name.className = 'name';
  appendListLabel(name, task);
  if (listEditing) {
    check.disabled = true;
    check.setAttribute('aria-hidden','true');
    if (status === 'done') check.textContent = '\u2713';
    name.setAttribute('aria-label',tr('Edit task: ') + task.name);
    row.onclick = event => {
      if (!gesture && taskEdit.hidden && !event.target.closest('.handle')) showTaskEditor(task, name);
    };
  } else if (status !== 'done') {
    check.onclick = () => completeListTask(task,slot);
    name.onclick = () => {
      if (suppressTaskTap !== task.id && taskEdit.hidden) completeListTask(task,slot);
    };
  } else {
    check.disabled = true;
    if (status === 'done') {
      check.textContent = '✓';
      const restore = () => {
        if (suppressTaskTap !== task.id && taskEdit.hidden) restoreCompleted(task,slot);
      };
      name.onclick = event => { event.stopPropagation(); restore(); };
      row.onclick = event => {
        if (!event.target.closest('.sw, .handle')) restore();
      };
    }
  }
  const toggle = listEditing ? rowPencil() : repeatSwitch(task);
  const handle = document.createElement('button');
  handle.className = 'handle';
  handle.innerHTML = gripIcon;
  handle.setAttribute('aria-label', tr('Reorder'));
  handle.onpointerdown = event => begin(event, row, slot, task, true);
  row.onpointerdown = event => {
    if (!listEditing && !event.target.closest('.check, .sw, .handle')) begin(event, row, slot, task, false);
  };
  row.append(check, name, toggle, handle);
  slot.append(background, row);
  return slot;
}


// Keep the model and live miniature nodes intact until release.
function startBottleSort(event, id, deck) {
  const from = bottles.findIndex(bottle => bottle.id === id);
  if (from < 0) return;
  const nodes = deck ? [...bottleTrack.children]
    : [...$('list-groups').querySelectorAll('[data-bottle-id]')];
  const boxes = nodes.map(node => node.getBoundingClientRect());
  const centers = nodes.map((node, i) => {
    if (deck) return boxes[i].left + boxes[i].width / 2;
    const header = node.querySelector('.sep').getBoundingClientRect();
    return header.top + header.height / 2;
  });
  const start = deck ? event.clientX : event.clientY;
  gesture = {
    id: event.pointerId, bottleSort: true, deck, nodes, boxes, centers, from, to: from,
    start, pointer: start, scrollStart: deck ? bottleScroll.scrollLeft : window.scrollY,
  };
  if (deck) {
    deckGesture = null;
    bottleScroll.classList.add('dragging');
  }
  root.setPointerCapture(event.pointerId);
  nodes[from].classList.add('sorting');
  for (const node of nodes) if (node !== nodes[from]) node.classList.add('sort-neighbor');
}

function previewBottleSort(g) {
  const { deck, boxes, nodes, centers, from } = g;
  const scroll = deck ? bottleScroll.scrollLeft : window.scrollY;
  const delta = g.pointer - g.start + scroll - g.scrollStart;
  if (!g.moved && Math.abs(delta) < 5) return;
  g.moved = true;
  const axis = deck ? 'X' : 'Y';
  const min = deck ? boxes[0].left - boxes[from].left : boxes[0].top - boxes[from].top;
  const max = deck ? boxes.at(-1).right - boxes[from].right : boxes.at(-1).bottom - boxes[from].bottom;
  nodes[from].style.transform = 'translate' + axis + '(' + clamp(delta, min, max) + 'px)' +
    (deck ? ' translateY(-5px) scale(1.08)' : '');
  // Use the original slots, never the animated neighbors, for hit testing.
  const position = centers[from] + delta;
  let to = from;
  while (to > 0 && position < (centers[to] + centers[to - 1]) / 2) to--;
  while (to < nodes.length - 1 && position > (centers[to] + centers[to + 1]) / 2) to++;
  if (to === g.to) return;
  g.to = to;
  const step = deck ? centers[1] - centers[0] : boxes[from].height + boxes[1].top - boxes[0].bottom;
  nodes.forEach((node, i) => {
    if (i === from) return;
    const shift = i >= to && i < from ? step : i <= to && i > from ? -step : 0;
    node.style.transform = shift ? 'translate' + axis + '(' + shift + 'px)' : '';
  });
}

function finishBottleSort(g, cancel) {
  for (const node of g.nodes) {
    node.classList.remove('sorting', 'sort-neighbor');
    node.style.transform = '';
  }
  if (!cancel && g.from !== g.to) {
    save();
    const [bottle] = bottles.splice(g.from, 1);
    bottles.splice(g.to, 0, bottle);
    renderDeck();
    renderList();
    $('undo').disabled = false;
    persist();
  }
  if (g.deck) {
    deckClickAfter = performance.now() + 250;
    bottleScroll.classList.remove('dragging');
  }
}

function begin(event, row, slot, task, reorder, bottle) {
  if (gesture || !event.isPrimary || event.button !== 0) return;
  if (reorder) event.preventDefault();
  event.stopPropagation();
  gesture = {
    id: event.pointerId, x: event.clientX, y: event.clientY,
    row, slot, task, reorder, bottle, pointerY: event.clientY, scrollStart: window.scrollY,
  };
  row.style.transition = 'none';
  if (!reorder) suppressTaskTap = null;
  if (!reorder && (bottle || event.target.closest('.name'))) {
    const g = gesture;
    g.longPress = setTimeout(() => {
      if (gesture !== g) return;
      gesture = null;
      consumeEditorPress(g.id);
      if (bottle) {
        showBottleEditor(bottle, row.querySelector('.section-toggle'));
        return;
      }
      suppressTaskTap = task.id;
      showTaskEditor(task, row.querySelector('.name'));
    }, LIST_LONG_PRESS_MS);
  }
  if (reorder) {
    root.setPointerCapture(event.pointerId);
    gesture.pointerX = event.clientX;
    const box = row.getBoundingClientRect();
    const preview = row.cloneNode(true);
    preview.classList.add('drag-preview');
    preview.inert = true;
    Object.assign(preview.style, { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px' });
    document.body.append(preview);
    gesture.preview = preview;
    slot.classList.add('drag-source');
    root.classList.add('task-dragging');
  }
}

const footer = document.querySelector('.footer');

function listDrop(g, x, y) {
  if (y < 0 || y >= footer.getBoundingClientRect().top) return null;
  let group = [...$('list-groups').querySelectorAll('.list-group')].find(node => {
    const box = node.getBoundingClientRect();
    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  });
  if (!group || (group.dataset.status === 'done' && g.task.status !== 'done')) return null;
  if (group.dataset.status === 'active' && g.task.status === 'done') {
    const original = completedDestination(g.task);
    if (original.status === 'jar') group = $('jar-' + original.bottleId).parentElement;
  }
  const rows = group.querySelector('.section');
  const slots = rows.hidden ? [] : [...rows.querySelectorAll('.slot[data-id]:not([hidden])')].filter(slot => slot !== g.slot);
  const before = slots.find(slot => {
    const box = slot.getBoundingClientRect();
    return y < box.top + box.height / 2;
  });
  return { group, before, marker: before ?? slots.at(-1) };
}

function clearDrop(drop) {
  drop?.group.classList.remove('drop-target');
  drop?.marker?.classList.remove('insert-before', 'insert-after');
}

function updateListDrag() {
  const g = gesture;
  g.preview.style.transform = 'translate(' + (g.pointerX - g.x) + 'px,' + (g.pointerY - g.y) + 'px)';
  const drop = listDrop(g, g.pointerX, g.pointerY);
  if (drop?.group === g.drop?.group && drop?.before === g.drop?.before) return;
  clearDrop(g.drop);
  g.drop = drop;
  drop?.group.classList.add('drop-target');
  drop?.marker?.classList.add(drop.before ? 'insert-before' : 'insert-after');
}

function moveListTask(task, { group, before }) {
  const { status, bottleId: id } = group.dataset;
  const bottleId = id === undefined ? undefined : Number(id);
  const members = records.filter(item => item.status === status &&
    (status !== 'jar' || item.bottleId === bottleId));
  const next = before && members.find(item => item.id === Number(before.dataset.id));
  const old = members.indexOf(task);
  if (old >= 0 && members[old + 1] === next) return;
  save();
  records.splice(records.indexOf(task), 1);
  assignLocation(task, status, bottleId);
  const last = members.filter(item => item !== task).at(-1);
  const index = next ? records.indexOf(next) : last ? records.indexOf(last) + 1 : records.length;
  records.splice(index, 0, task);
  sync();
}

function scrollListDuringDrag(dt) {
  if (!gesture?.reorder && !gesture?.bottleSort) return;
  if (gesture.deck) {
    if (gesture.moved) {
      scrollDeckAtEdge(gesture.pointer, bottleScroll.getBoundingClientRect(), dt);
      previewBottleSort(gesture);
    }
    return;
  }
  if (gesture.bottleSort && !gesture.moved) return;
  const y = gesture.bottleSort ? gesture.pointer : gesture.pointerY;
  const bottom = footer.getBoundingClientRect().top;
  const edge = 60;
  const top = document.querySelector('.select-bar').getBoundingClientRect().bottom;
  const speed = y < top + edge ? -clamp((top + edge - y) / edge, 0, 1)
    : y > bottom - edge ? clamp((y - bottom + edge) / edge, 0, 1) : 0;
  if (speed) {
    window.scrollBy(0, speed * 12 * dt);
    if (gesture.bottleSort) previewBottleSort(gesture);
    else updateListDrag();
  }
}

root.addEventListener('pointermove', event => {
  const g = gesture;
  if (!g || g.id !== event.pointerId) return;
  if (g.bottleSort) {
    g.pointer = g.deck ? event.clientX : event.clientY;
    previewBottleSort(g);
    return;
  }
  const dx = event.clientX - g.x;
  const dy = event.clientY - g.y;
  if (g.reorder) {
    if (Math.hypot(dx,dy) >= 5) g.moved = true;
    g.pointerX = event.clientX;
    g.pointerY = event.clientY;
    updateListDrag();
    return;
  }
  if (!g.horizontal) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
    clearTimeout(g.longPress);
    if (dx >= 0 || -dx <= Math.abs(dy)) {
      finish(event, true);
      return;
    }
    g.horizontal = true;
    g.row.parentElement.classList.add('swiping');
    root.setPointerCapture(event.pointerId);
  }
  g.row.style.transform = 'translateX(' + Math.min(0, dx) + 'px)';
});

function finish(event, cancel) {
  const g = gesture;
  if (!g || g.id !== event.pointerId) return;
  gesture = null;
  if (g.bottleSort) {
    if (!cancel) {
      g.pointer = g.deck ? event.clientX : event.clientY;
      previewBottleSort(g);
    }
    finishBottleSort(g, cancel);
    if (listEditing && !g.deck && !cancel && !g.moved) {
      const button = g.nodes[g.from].querySelector('.section-toggle');
      showBottleEditor(bottles[g.from], button);
    }
    return;
  }
  clearTimeout(g.longPress);
  if (g.horizontal) g.row.parentElement.classList.remove('swiping');
  const dx = event.clientX - g.x;
  const dy = event.clientY - g.y;
  if (g.reorder) {
    const distance = dy + window.scrollY - g.scrollStart;
    const drop = !cancel && Math.abs(distance) > 5 && listDrop(g, event.clientX, event.clientY);
    clearDrop(g.drop);
    g.preview.remove();
    g.slot.classList.remove('drag-source');
    root.classList.remove('task-dragging');
    if (drop) moveListTask(g.task, drop);
    else if (listEditing && !cancel && Math.hypot(dx,dy) < 5 && !g.moved) {
      showTaskEditor(g.task, g.row.querySelector('.name'));
    }
  } else if (!cancel && g.horizontal && dx < 0 && -dx > Math.abs(dy) &&
      -dx >= (g.bottle ? BOTTLE_DELETE_SWIPE_PX : g.row.getBoundingClientRect().width / 2)) {
    if (g.bottle) {
      g.row.style.transform = '';
      showBottleEditor(g.bottle, g.row.querySelector('.section-toggle'), {deleting: true});
    } else {
      remove(g.task);
    }
  } else {
    g.row.style.transition = 'transform .18s';
    g.row.style.transform = 'translateX(0)';
  }
}

root.addEventListener('pointerup', event => finish(event, false));
root.addEventListener('pointercancel', event => finish(event, true));
root.addEventListener('lostpointercapture', event => {
  if (event.target === root) finish(event, true);
});


function open(value, id = selectedBottle) {
  waves.length=0;
  for (const b of inside ? notes : balls) {
    if (b.motion) b.motion.flow=null;
  }
  if (value) {
    const origin = deckMap().get(id)?.querySelector('svg').getBoundingClientRect();
    const canvas = $('stage').getBoundingClientRect();
    if (!origin) return;
    selectedBottle = id;
    carouselSelection[+mailMode]=id;
    renderCarousel();
    bottleOrigin = { x: origin.left - canvas.left, y: origin.top - canvas.top, width: origin.width, height: origin.height };
    notes = bottleScenes.get(id)?.bubbles ?? [];
  }
  if (inside !== value) {
    bottleSession = value ? new WeakMap() : null;
    bottleBarUntil = 0;
  }
  inside = value;
  document.documentElement.classList.toggle('bottle-open', value);
  updateUndoButton();
  held = null;
  highlightBottle(null);
  bottleScroll.classList.remove('dragging');
  bottleSwipe = null;
  bottleSlide = 0;
  if (value || tab !== 'bubble') bottlePull = 0;
  editBottle.hidden = !value;
  editTasks.hidden = value || !editBubble;
  editBottle.classList.toggle('cap-edit', value);
  editBottle.removeAttribute('style');
  if (value) editBottle.style.visibility = 'hidden';
  editBottle.setAttribute('aria-label', tr(value ? 'Edit bottle' : 'Edit Bubble tasks'));
  $('bottle-deck').setAttribute('aria-hidden', value);
  $('bottle-deck').inert = value;
  const input = $('input');
  input.placeholder = tr('Add a task');
  input.setAttribute('aria-label', input.placeholder);
}

function switchTab(value) {
  if (gesture) return;
  if (selecting && value !== 'list') toggleSelection(false);
  if (listEditing && value !== 'list') { setListEditing(false); renderList(); }
  if (value !== tab) stopCelebration();
  tab = value;
  open(false);
  $('stage').hidden = value !== 'bubble';
  $('list').hidden = value !== 'list';
  $('calendar').hidden = value !== 'calendar';
  footer.hidden = value === 'calendar';
  for (const [id, mode] of [['bubble','bubble'],['listtab','list'],['calendartab','calendar']]) {
    $(id).classList.toggle('selected', value === mode);
    $(id).setAttribute('aria-pressed', value === mode);
  }
  if (value === 'calendar') {
    calendar.clock();
    calendar.show();
  }
  resize();
}

$('bubble').onclick = () => switchTab('bubble');
$('listtab').onclick = () => switchTab('list');
$('calendartab').onclick = () => switchTab('calendar');
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.target.closest('.overlay, dialog') && inside && !held && !root.inert &&
      !document.querySelector('dialog[open], .overlay:not([hidden])')) open(false);
});
const undoButton = $('undo');
const backIcon = '<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12H4m7-7-7 7 7 7"/></svg>';
function updateUndoButton() {
  const back = inside && !bottleSession.has(history.at(-1));
  const label = back ? tr('Back to Bubble') : tr('Undo');
  if (!undoButton.firstElementChild || undoButton.getAttribute('aria-label') !== label) {
    undoButton.innerHTML = back ? backIcon : undoIcon;
    undoButton.setAttribute('aria-label', label);
  }
  undoButton.disabled = !inside && !history.length;
}

async function slideForUndo(target) {
  const pages=deckPages();
  const from = pages.findIndex(b => b.id === selectedBottle);
  const to = pages.findIndex(b => b.id === target);
  if (to < 0 || from === to) return;
  const previous = pages[from];
  open(true, target);
  if (reduceMotion.matches) return;
  // Slide directly from the visible bottle, even across skipped bottles.
  undoSlideFrom = previous;
  bottleSlide = Math.sign(to - from);
  const start = performance.now();
  await new Promise(resolve => {
    function step(now) {
      const t = clamp((now - start) / 320, 0, 1);
      bottleSlide = Math.sign(to - from) * (1 - t*t*(3 - 2*t));
      if (t < 1) requestAnimationFrame(step);
      else requestAnimationFrame(resolve);
    }
    requestAnimationFrame(step);
  });
  undoSlideFrom = null;
}
// Some mobile browsers suppress the synthesized click after a swipe.
function bindTouchTap(button, allowHold = false) {
  let touch;
  button.addEventListener('touchstart', event => {
    touch = event.touches.length === 1 ? event.touches[0] : null;
  }, { passive: true });
  button.addEventListener('touchmove', event => {
    const point = event.touches[0];
    if (touch && Math.hypot(point.clientX - touch.clientX, point.clientY - touch.clientY) > (allowHold ? 16 : 8)) {
      touch = null;
    }
  }, { passive: true });
  button.addEventListener('touchcancel', () => { touch = null; });
  button.addEventListener('touchend', event => {
    const start = touch;
    touch = null;
    const point = event.changedTouches[0];
    if (!start || start.identifier !== point.identifier || event.touches.length || (!allowHold && !event.cancelable) ||
        !button.contains(document.elementFromPoint(point.clientX, point.clientY))) return;
    if (event.cancelable) event.preventDefault();
    button.click();
  }, { passive: false });
}
bindTouchTap(undoButton);
bindTouchTap($('select-tasks'));
undoButton.onclick = async () => {
  if (selecting || gesture || resetInFlight || root.inert || editSession) return;
  if (inside) {
    if (held || bottleSwipe || !$('bottle-modal').hidden) return;
    const snapshot = history.at(-1);
    if (!bottleSession.has(snapshot)) return open(false);
    const target = bottleSession.get(snapshot);
    if (target !== selectedBottle) {
      root.inert = true;
      try {
        await slideForUndo(target);
      } finally {
        root.inert = false;
      }
      if (!inside || history.at(-1) !== snapshot) return;
    }
  }
  if (!history.length) return;
  const archived = history.at(-1).archiveUndo;
  if (archived) {
    root.inert = true;
    try {
      await calendarHistory.restoreEntry(archived.day, archived.task);
    } catch {
      window.alert(tr('Could not undo this change. Please try again.'));
      return;
    } finally {
      root.inert = false;
    }
  }
  const rowSizes = rememberRows();
  ({ records, bottles, mails } = history.pop());
  // Undo never rewinds the reset clock. Restore already opened envelopes as
  // live tasks without replaying their arrival or scheduling a second reset.
  if (mails.some(m=>m.day<=lastDate)) {
    const restored=planDelivery(lastDate,dateKey(0),false);
    records=restored.next;
    mails=restored.pending;
  }
  arrival=pendingArrival=null;
  if (!deckPages().some(bottle => bottle.id === selectedBottle)) {
    selectedBottle = bottles[0]?.id ?? null;
    open(false);
  }
  held = null;
  pops = [];
  afterglows = [];
  waves = [];
  bottleFlights = [];
  sync();
  revealRestoredRows(rowSizes);
};
function addTask(name, bottleId, color, memo = '', auto = false, schedule = {}) {
  const envelope=mailMode && inside && mailFor(bottleId);
  if (envelope) {
    const before=taskSnapshot();
    const task={name,id:uid++,auto,color,memo,...schedule};
    envelope.order=mailOrder(envelope);
    envelope.items.push(task);
    envelope.order=mailOrder(envelope);
    commitMail(before);
    return task;
  }
  save();
  const task = { name, id: uid++, auto, color, memo, ...schedule };
  assignLocation(task, bottleId == null ? 'active' : 'jar', bottleId);
  records.unshift(task);
  sync();
  return task;
}

function setupQuickEntry(form, input) {
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'entry-toggle';
  toggle.setAttribute('aria-label', tr('Task details'));
  toggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h3m6 0h9M3 17h9m6 0h3"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/></svg>';
  form.append(toggle);
  setupTaskEntry(toggle, () => inside ? selectedBottle : null, input);
}

function styleEntryFields(fields) {
  const icon = path => '<svg class="entry-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="' + path + '"/></svg>';
  const memo = fields.querySelector('[data-field="task-memo-field"]');
  memo.querySelector('label').remove();
  memo.insertAdjacentHTML('afterbegin', icon('M6 3h9l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 10h8m-8 5h5'));
  const colors = fields.querySelector('fieldset');
  colors.querySelector('legend').insertAdjacentHTML('afterbegin', icon('M12 3a9 9 0 1 0 0 18c3 0-2-6 3-6h3c5 0 3-12-6-12ZM7 11h.5M11 7h.5M16 9h.5M8 15h.5'));
  const repeat = fields.querySelector('[data-field="task-repeat-field"]');
  repeat.querySelector('label').insertAdjacentHTML('afterbegin', icon('M3 11a9 9 0 0 1 16-5l1 2m0-5v5h-5M21 13A9 9 0 0 1 5 18l-1-2m0 5v-5h5'));
  const details = fields.querySelector('details');
  const date = document.createElement('div');
  date.dataset.field = 'task-due';
  date.append(...details.querySelectorAll('.due-control'));
  details.replaceWith(date);
}

function sizeEntryMemo(memo) {
  memo.style.height = 'auto';
  memo.style.height = memo.scrollHeight + memo.offsetHeight - memo.clientHeight + 'px';
}

function bindSheetSwipe(panel, dismiss) {
  const handle = panel.querySelector('.close-editor');
  let start, distance = 0, suppressTap = false;
  function begin(point) {
    suppressTap = false;
    start = {x:point.clientX, y:point.clientY};
  }
  function move(point) {
    if (!start || panel.inert) return;
    const dy = point.clientY - start.y;
    const dx = Math.abs(point.clientX - start.x);
    if (!suppressTap) {
      if (Math.max(dx, Math.abs(dy)) < 6) return;
      if (dy <= dx) { start = null; return; }
      suppressTap = true;
      for (const animation of panel.getAnimations()) animation.cancel();
    }
    distance = Math.max(0, dy);
    panel.style.transform = 'translateY(' + distance + 'px)';
    return true;
  }
  function end(cancelled) {
    if (!start) return;
    start = null;
    if (!suppressTap || panel.inert) return;
    if (!cancelled && distance >= Math.min(90, panel.offsetHeight * .22)) {
      dismiss();
    } else {
      const from = panel.style.transform;
      panel.style.removeProperty('transform');
      if (!reduceMotion.matches) panel.animate({transform:[from,'translateY(0)']},{duration:200,easing:easeOut});
    }
  }
  handle.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    handle.setPointerCapture(event.pointerId);
    begin(event);
  };
  handle.onpointermove = event => { if (handle.hasPointerCapture(event.pointerId)) move(event); };
  handle.onpointerup = event => { if (event.isPrimary) end(false); };
  handle.onlostpointercapture = () => end(true);
  handle.onclick = event => { if (!event.detail || !suppressTap) dismiss(); };

  // Outside the handle, let fields and scrolled content retain native gestures.
  panel.addEventListener('touchstart', event => {
    if (event.touches.length !== 1) return end(true);
    if (panel.scrollTop > 0 || event.target.closest('button,input,textarea,select,label')) return;
    begin(event.touches[0]);
  }, {passive:true});
  panel.addEventListener('touchmove', event => {
    if (event.target === handle || !start) return;
    if (!event.cancelable) return end(true);
    if (move(event.touches[0])) event.preventDefault();
  }, {passive:false});
  panel.ontouchend = event => {
    if (event.target !== handle) end(false);
  };
  panel.ontouchcancel = () => end(true);
}

const sheetTiming = {duration:280, easing:'cubic-bezier(0.22, 1, 0.36, 1)'};
const memoOpening = {...sheetTiming, duration:340};
function closeSheet(dialog, content, toggle) {
  if (!dialog.open || content.inert) return;
  let slide;
  function finish() {
    dialog.close();
    if (dialog === memoSheet) updateEditorViewport();
    else dialog.remove();
    slide?.cancel();
    content.style.removeProperty('transform');
    dialog.style.removeProperty('--view-height');
    content.inert = false;
    if (toggle.isConnected) {
      if (toggle.matches('#add-bottle-task, .entry-toggle, .memo-open') && !document.documentElement.classList.contains('keyboard-nav')) toggle.blur();
      else toggle.focus({preventScroll:true});
    }
    checkReminders();
  }
  if (reduceMotion.matches || !content.animate) return finish();
  const start = getComputedStyle(content).transform;
  // Keep the same panel height while dismissing the software keyboard.
  dialog.style.setProperty('--view-height', dialog.getBoundingClientRect().height + 'px');
  dialog.classList.add('dismissing');
  content.inert = true;
  slide = content.animate({transform:[start,'translateY(100%)']},{...sheetTiming,fill:'forwards'});
  slide.onfinish = finish;
}
function openSheet(sheet, panel, toggle, memo) {
  if (sheet !== memoSheet) updateEditorViewport();
  if (memo) fitEntrySheet(sheet);
  if (!sheet.isConnected) document.body.append(sheet);
  toggle.setAttribute('aria-expanded','true');
  sheet.classList.remove('dismissing');
  const animate = !reduceMotion.matches && panel.animate;
  if (animate && sheet !== memoSheet) panel.style.transform = 'translateY(100%)';
  // Focus the visible field synchronously within the user's tap before
  // starting the transform. Off-screen focus can pan the iOS viewport.
  sheet.showModal();
  if (sheet === memoSheet) memoInput.focus({preventScroll:true});
  if (memo) sizeEntryMemo(memo);
  panel.scrollTop = 0;
  if (animate) {
    // Resolve the dialog's final height before using it as the translation distance.
    panel.getBoundingClientRect();
    panel.animate({transform:['translateY(100%)','translateY(0)']},sheet === memoSheet ? memoOpening : sheetTiming);
    panel.style.removeProperty('transform');
  }
}

const memoSheet = $('memo-sheet');
const memoPanel = memoSheet.querySelector('.memo-panel');
const memoInput = memoPanel.querySelector('textarea');
let memoSource = null;

function releaseMemoLayout() {
  const style = $('task-edit-modal').style;
  if (!style.getPropertyValue('--view-height')) return;
  for (const key of ['--keyboard-top','--keyboard-bottom','--view-height']) style.removeProperty(key);
}
taskForm.addEventListener('focusin', event => {
  if (event.target.matches('input,select') && !memoSheet.open) releaseMemoLayout();
});

function openMemoSheet(source, button) {
  if (memoSheet.open) return;
  // Keep the editor's current layout while only the sheet follows the keyboard.
  if (source === taskMemo) {
    const style = getComputedStyle(taskEdit);
    const height = taskEdit.clientHeight;
    const top = parseFloat(style.paddingTop);
    const bottom = parseFloat(style.paddingBottom);
    taskEdit.style.setProperty('--keyboard-top', top + 'px');
    taskEdit.style.setProperty('--keyboard-bottom', bottom + 'px');
    taskEdit.style.setProperty('--view-height', (height-top-bottom) + 'px');
  }
  memoSource = source;
  $('memo-title').textContent = tr('Memo');
  for (const close of memoPanel.querySelectorAll('button')) close.setAttribute('aria-label',tr('Close'));
  memoInput.value = source.value;
  openSheet(memoSheet,memoPanel,button);
}

// Keep the original form responsible for autosave, Undo and creation drafts.
function syncMemo(event) {
  if (!memoSource || memoSource.value === memoInput.value) return;
  memoSource.value = memoInput.value;
  memoSource.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:!!event?.isComposing}));
}
function dismissMemo() {
  if (!memoSource || memoPanel.inert) return;
  syncMemo();
  if (memoSource === taskMemo) flushEditor(taskForm);
  const button = memoSource.parentElement.querySelector('.memo-open');
  button.setAttribute('aria-expanded','false');
  memoSource = null;
  closeSheet(memoSheet,memoPanel,button);
}
memoInput.oninput = syncMemo;
memoInput.oncompositionend = () => {
  syncMemo();
  memoSource?.dispatchEvent(new Event('compositionend',{bubbles:true}));
};
memoPanel.querySelector('.memo-close').onclick = dismissMemo;
memoSheet.oncancel = event => { event.preventDefault(); dismissMemo(); };
memoSheet.onclick = event => { if (event.target === memoSheet) dismissMemo(); };
bindSheetSwipe(memoPanel,dismissMemo);

function setupSettings() {
  const dialog = $('settings');
  const panel = dialog.querySelector('.entry-options');
  const toggle = $('open-settings');
  const error = dialog.querySelector('[role=status]');
  function bindSwitch(button, key) {
    function render() {
      button.classList.toggle('on', preferences[key]);
      button.setAttribute('aria-checked', String(preferences[key]));
    }
    button.onclick = () => {
      preferences[key] = !preferences[key];
      error.hidden = persist();
      if (!error.hidden) preferences[key] = !preferences[key];
      render();
      if (key === 'dark') applyAppearance();
      if (!preferences.effects) celebrations.stop();
    };
    render();
  }
  bindSwitch($('dark-mode'), 'dark');
  bindSwitch($('effects-enabled'), 'effects');
  addSwatches('single');
  const palette = $('single-palette');
  const swatches = [...palette.querySelectorAll('input')];
  const selects = {language:$('language'), speed:$('bubble-speed'), size:$('bubble-size'), colorMode:$('bubble-color')};
  const localize = bindLabels(document.body);
  function applyLanguage() {
    document.documentElement.lang = preferences.language;
    localize();
    editOptions.refreshDueField();
  }
  applyLanguage();
  function renderOptions() {
    for (const [key, control] of Object.entries(selects)) control.value = preferences[key];
    palette.hidden = preferences.colorMode !== 'single';
    for (const radio of swatches) radio.checked = radio.value === preferences.tint;
  }
  function update(key, value) {
    const previous = preferences[key];
    preferences[key] = value;
    error.hidden = persist();
    if (!error.hidden) preferences[key] = previous;
    else if (key === 'language') {
      applyLanguage();
      sync(false);
      for (const button of document.querySelectorAll('.inline-entry')) button.textContent = tr('＋ Add a task');
      editBottle.setAttribute('aria-label', tr(inside ? 'Edit bottle' : 'Edit Bubble tasks'));
      listEditButton.setAttribute('aria-label', listEditing ? tr('Done editing') : tr('Edit items'));
    }
    else if (key === 'colorMode' || key === 'tint' || key === 'size') {
      // Refresh only the bubble colors, leaving task colors and undo history intact.
      const tasks = new Map(records.map(task => [task.id, task]));
      function recolor(group) {
        group.forEach((b, index) => {
          b.target = bubbleColor(tasks.get(b.id), index, group.length);
          b.col = b.target.slice();
        });
      }
      recolor(balls);
      for (const [id,scene] of bottleScenes) if (!mailFor(id)) recolor(scene.bubbles);
      if (mailMode) sync(false);
    }
    renderOptions();
  }
  for (const [key, control] of Object.entries(selects)) control.onchange = () => update(key, control.value);
  for (const radio of swatches) radio.onchange = () => update('tint', radio.value);
  renderOptions();
  dialog.remove();
  const dismiss = () => {
    toggle.setAttribute('aria-expanded','false');
    closeSheet(dialog, panel, toggle);
  };
  bindSheetSwipe(panel, dismiss);
  dialog.oncancel = event => { event.preventDefault(); dismiss(); };
  dialog.onclick = event => { if (event.target === dialog) dismiss(); };
  toggle.onclick = () => openSheet(dialog, panel, toggle);
}
setupSettings();

function setupTaskEntry(toggle, destination, input, onAdded, saveEntry) {
  toggle.setAttribute('aria-expanded','false');
  toggle.setAttribute('aria-haspopup','dialog');
  let sheet, panel, options, sheetName, localize;
  function dismiss() {
    if (!sheet?.open || panel.inert) return;
    if (input) input.value = sheetName.value;
    toggle.setAttribute('aria-expanded','false');
    toggle.classList.toggle('has-options',(!input && !!sheetName.value) || Object.values(options.values()).some(Boolean));
    closeSheet(sheet, panel, toggle);
  }
  function show() {
    localize();
    options.refreshDueField();
    sheet.setAttribute('aria-label', tr('Task details'));
    if (input) sheetName.value = input.value;
    openSheet(sheet, panel, toggle, options.taskMemo);
  }
  function submit(event) {
    event.preventDefault();
    if (panel?.inert) return;
    const source = sheet?.open ? sheetName : input;
    const name = source.value.trim();
    if (!name) {
      source.focus();
      return;
    }
    if (panel && !panel.checkValidity()) {
      if (!sheet.open) show();
      panel.reportValidity();
      return;
    }
    const {memo,color,auto,repeatDays,dueDate,remindDays} = options?.values() ?? {};
    const schedule = dueDate ? {dueDate,remindDays,reminded:false} : {};
    if (saveEntry && !saveEntry({name,color,memo,auto,repeatDays,...schedule})) return false;
    dismiss();
    if (input) input.value = '';
    sheet = panel = options = sheetName = null;
    toggle.classList.remove('has-options');
    if (!saveEntry) addTask(name,destination(),color,memo,auto,{...schedule,repeatDays});
    onAdded?.();
    if (dueDate && !saveEntry) checkReminders();
    return true;
  }
  if (input) input.form.onsubmit = submit;
  toggle.onclick = () => {
    if (!sheet) {
      sheet = document.createElement('dialog');
      sheet.className = 'entry-sheet';
      sheet.oncancel = event => { event.preventDefault(); dismiss(); };
      sheet.onclick = event => { if (event.target === sheet) dismiss(); };
      panel = document.createElement('form');
      panel.className = 'entry-options bottle-form';
      panel.tabIndex = -1;
      panel.autofocus = true;
      panel.id = saveEntry ? 'mail-task-options' : input ? 'new-task-options' : 'new-task-options-' + destination();
      sheet.append(panel);
      panel.innerHTML = '<button class="close-editor" type="button" aria-label="Close"></button>' +
        '<div class="entry-heading"><svg class="entry-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 16 16 4a3 3 0 0 1 4 4L8 20l-5 1Zm10-10 4 4"/></svg>' +
        '<input placeholder="Task name" aria-label="Task name" autocomplete="off" enterkeyhint="done"></div>';
      sheetName = panel.querySelector('input');
      bindSheetSwipe(panel, dismiss);
      const fields = optionTemplate.cloneNode(true);
      for (const el of fields.querySelectorAll('[id]')) el.id = panel.id + '-' + el.id;
      for (const label of fields.querySelectorAll('label[for]')) label.htmlFor = panel.id + '-' + label.htmlFor;
      styleEntryFields(fields);
      panel.append(...fields.children);
      panel.insertAdjacentHTML('beforeend','<button type="submit" class="entry-add">&#65291; Add task</button>');
      options = bindTaskOptions(panel);
      const memo = options.taskMemo;
      memo.placeholder = 'Memo';
      memo.setAttribute('aria-label','Memo');
      localize = bindLabels(panel);
      memo.rows = 1;
      memo.oninput = () => sizeEntryMemo(memo);
      panel.onsubmit = submit;
    }
    show();
  };
  return ()=>submit({preventDefault(){}});
}

setupQuickEntry($('task-entry'), $('input'));

function bottleEntry(bottle) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'inline-entry';
  button.textContent = tr('＋ Add a task');
  setupTaskEntry(button, () => bottle.id);
  return button;
}

// Reminders follow the local calendar, independently of the Repeat cutoff.
function checkReminders() {
  if (document.hidden || resetInFlight || root.inert || selecting || gesture || held ||
      editingData() || document.querySelector('.entry-sheet[open]')) return;
  const today = calendarHistory.key(new Date());
  if (today === checkedReminderDay) return;
  checkedReminderDay = today;
  const moves = new Map();
  let changed = false;
  for (const task of records) {
    if (task.status === 'done' || task.status === 'waiting' || !reminderReady(task,today)) continue;
    task.reminded = true;
    task.remindedDay = today;
    changed = true;
    if (task.status === 'jar') moves.set(task.id,task.bottleId);
  }
  if (!changed) return;
  if (!moves.size) {
    persist();
    return;
  }
  // Undo restores the original bottle without triggering the same reminder again.
  save(moves.values().next().value);
  for (const task of records) {
    if (moves.has(task.id)) assignLocation(task,'active');
  }
  sync(true,moves);
}

async function checkSchedules() {
  const reset = await checkGeneration();
  checkReminders();
  return reset;
}

async function resumeTasks() {
  if (document.hidden) return;
  if (!await checkSchedules()) syncBadge();
}
window.addEventListener('pageshow', resumeTasks);
window.addEventListener('focus', resumeTasks);
document.addEventListener('visibilitychange', resumeTasks);
setInterval(() => {
  if (!document.hidden) checkSchedules();
}, 1000);
// Extend the drawing surface while retaining stage coordinates for controls and bottles.
const SIDE_BLEED = 6;
// Keep the bubble canvas aligned with the frame and stage hit coordinates.
let canvasLeft=0, canvasWidth=0;
function resize() {
  const rect = $('stage').getBoundingClientRect();
  if (!rect.width) return;
  const bounds=root.getBoundingClientRect();
  canvasLeft=bounds.left-rect.left;
  canvasWidth=bounds.width;
  cv.style.left=canvasLeft+'px';
  cv.style.width=canvasWidth+'px';
  w = rect.width;
  h = rect.height;
  const d = Math.min(2,devicePixelRatio || 1);
  cv.width = canvasWidth*d;
  cv.height = h*d;
  c.setTransform(d,0,0,d,-canvasLeft*d,0);
}
const canvasObserver=new ResizeObserver(resize);
canvasObserver.observe($('stage'));
canvasObserver.observe(root);
function geo() {
  const origin = bottleOrigin ?? { x: w - 94, y: h - 85, width: 50, height: 82 };
  return {
    x: origin.x * (1 - zoom) + 6 * zoom,
    y: origin.y * (1 - zoom) + 6 * zoom,
    sx: (origin.width * (1 - zoom) + (w - 12) * zoom) / 100,
    sy: (origin.height * (1 - zoom) + (h - 12) * zoom) / 100,
  };
}

function screen(b,note) {
  if (note) {
    const g = geo();
    return {x:g.x+b.x*g.sx,y:g.y+b.y*g.sy,r:b.r*Math.min(g.sx,g.sy)};
  }
  return b.rise?.position ?? (arrival ? arrivalBubble(b) : b);
}

const REMINDER_RISE_MS = 3600;
const REMINDER_EXIT_MS = 3100;
function smoothRise(t) {
  t = clamp(t,0,1);
  return t*t*(3-2*t);
}
function startReminderFlights(moves) {
  let index = 0, exitIndex = 0;
  const sources = inside ? new Map(notes.map(b=>[b.id,b])) : null;
  for (const bubble of balls) {
    if (!moves.has(bubble.id)) continue;
    const bottleId = moves.get(bubble.id);
    const rise = bubble.rise = {bottleId, fromEdge:mailMode || bottleScroll.inert, age:-Math.min(index++,6)*380};
    const source = sources?.get(bubble.id);
    if (source && bottleId === selectedBottle) {
      rise.exit = {source, age:-Math.min(exitIndex++,6)*520};
    }
  }
}

function updateReminderFlights(ms) {
  if (!taskEdit.hidden || document.hidden) return;
  if (inside) {
    for (const b of balls) {
      const rise = b.rise;
      if (!rise?.exit) continue;
      if (reduceMotion.matches || rise.bottleId !== selectedBottle) delete rise.exit;
      else if (zoom > .95) {
        rise.exit.age += ms;
        if (rise.exit.age >= REMINDER_EXIT_MS) delete rise.exit;
      }
    }
    return;
  }
  if (zoom > .05) return;
  for (const b of balls) {
    const rise = b.rise;
    if (!rise) continue;
    delete rise.exit;
    rise.age += ms;
    if (reduceMotion.matches || rise.age >= REMINDER_RISE_MS || held?.b === b) {
      delete b.rise;
      continue;
    }
    if (!rise.origin) {
      const canvas = $('stage').getBoundingClientRect();
      const deck = bottleScroll.getBoundingClientRect();
      const icon = deckButtons.get(rise.bottleId)?.querySelector('svg')?.getBoundingClientRect();
      const center = icon && icon.left + icon.width/2;
      const tucked = rise.fromEdge || mailMode || bottleScroll.inert;
      const left = !tucked && (!icon || center < deck.left);
      const outside = tucked || left || center > deck.right;
      rise.origin = {
        x:outside ? (left ? -36 : w+36) : center-canvas.left,
        y:outside ? h*.78 : icon.top-canvas.top+icon.height*.1,
      };
    }
    if (rise.age < 0) continue;
    const t = rise.age/REMINDER_RISE_MS;
    const progress = smoothRise(t);
    const from = rise.origin;
    rise.position = {
      x:from.x+(b.x-from.x)*progress,
      y:from.y+(b.y-from.y)*progress - Math.min(44,b.y*.3)*Math.sin(Math.PI*t),
      r:b.r*(.08+.92*progress),
    };
  }
}
const dirs = bubblePhysics.dirs;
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

const graphemes = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('ja', { granularity: 'grapheme' }) : null;
const words = graphemes && new Intl.Segmenter('ja', { granularity: 'word' });
const measure = document.createElement('canvas').getContext('2d');
const labelFont = size => '500 ' + size + 'px system-ui';
const textWidth = text => measure.measureText(text).width;

// Only segment the prefix that could be visible, even for very long names.
function visibleText(name, budget) {
  let text = '';
  const parts = graphemes ? graphemes.segment(name) : name;
  for (const part of parts) {
    text += graphemes ? part.segment : part;
    if (textWidth(text) > budget) break;
  }
  return text;
}

function ellipsize(text, width) {
  if (textWidth(text) <= width) return text;
  if (textWidth('…') > width) return '';
  let prefix = '';
  for (const part of graphemes ? graphemes.segment(text) : text) {
    const next = prefix + (graphemes ? part.segment : part);
    if (textWidth(next + '…') > width) break;
    prefix = next;
  }
  return prefix.trimEnd() + '…';
}

const numericDate = /[0-9\uFF10-\uFF19]+(?:[\/\uFF0F][0-9\uFF10-\uFF19]+){1,2}/g;
function displayName(name) {
  return name.replace(numericDate, date => [...date].join('\u2060'));
}

function breakPoints(text) {
  const protectedCuts = new Set();
  for (const {index,0:date} of text.matchAll(numericDate)) {
    for (let i=1;i<date.length;i++) protectedCuts.add(index+i);
  }
  const boundaries = new Set();
  if (words) {
    for (const part of words.segment(text)) {
      // Prefer a break after a Japanese particle, keeping it with its noun.
      if (!/^(は|が|の|を|に|へ|と|も|で|や|から|まで|より|です|ます)$/.test(part.segment)) {
        boundaries.add(part.index);
      }
    }
  }
  const points = [];
  let end = 0;
  for (const part of graphemes ? graphemes.segment(text) : text) {
    end += (graphemes ? part.segment : part).length;
    if (protectedCuts.has(end)) continue;
    const prev = text[end-1], next = text[end] || '';
    const forbidden = /[「『（【〈《〔(“]/.test(prev) ||
      /[、。，．！？：；」』）】〉》〕…ーぁぃぅぇぉゃゅょっァィゥェォャュョッ,.!?:;)]/.test(next);
    const word = boundaries.has(end) || /\s/.test(prev) || /\s/.test(next);
    points.push({ end, word, forbidden });
  }
  return points;
}

function wrapLabel(text, points, widths) {
  const lines = [];
  let start = 0, splits = 0;
  for (const width of widths) {
    const rest = text.slice(start);
    if (textWidth(rest) <= width) return { lines: [...lines, rest], splits };
    if (lines.length === widths.length-1) {
      let last = ellipsize(rest, width);
      // Avoid leaving a fragment of a Latin word or an opening bracket before the ellipsis.
      last = last.replace(/(\S)\s+[a-z]+…$/i, '$1…').replace(/(.+)[「『（【〈《〔(“]…$/, '$1…');
      if (!last) return null;
      return { lines: [...lines, last], splits, truncated: true };
    }
    let preferred, legal, fit;
    for (const p of points) {
      if (p.end <= start) continue;
      if (textWidth(text.slice(start, p.end).trimEnd()) > width) break;
      fit = p;
      if (p.forbidden) continue;
      legal = p;
      if (p.word) preferred = p;
    }
    const cut = preferred || legal || fit;
    if (!cut) return null;
    if (!preferred) splits++;
    lines.push(text.slice(start, cut.end).trimEnd());
    start = cut.end;
    while (/\s/.test(text[start] || '')) start++;
  }
}

function bubbleLabel(name, radius, due) {
  measure.font = labelFont(12);
  const text = visibleText(name, 6 * radius + 12);
  const points = breakPoints(text);
  const normal = radius >= 110 ? 18 : radius >= 85 ? 17 : 16;
  let best = { lines: [], size: 12, score: -Infinity };
  for (let size = normal; size >= 12; size--) {
    measure.font = labelFont(size);
    const step = size * 1.35;
    for (let rows = 1; rows <= 3; rows++) {
      // Fit each line's corners inside the smallest deformed outline.
      const widths = Array.from({ length: rows }, (_, i) => {
        const y = Math.abs((i - (rows-1)/2)*step - (due ? 7 : 0)) + size*.55;
        return 2*Math.sqrt(Math.max(0, (radius*.85)**2 - y*y));
      });
      if (widths[0] < size) break;
      const result = wrapLabel(text, points, widths);
      if (!result) continue;
      const length = result.lines.join('').length;
      const score = result.truncated ? length - result.splits : 10000 + size - result.splits*3;
      if (score > best.score) best = { lines: result.lines, size, score };
      if (!result.truncated && !result.splits) return best;
    }
  }
  if (!best.lines.length && textWidth('…') <= radius*1.7) best.lines = ['…'];
  return best;
}

function drawBubbleLabel(b, p, alpha) {
  const label = b.label;
  if (!label || !label.lines.length) return;
  const { lines, size } = label;
  const step = size*1.35;
  c.font = labelFont(size);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = preferences.dark ? '#f1f6ff' : '#34465f';
  c.globalAlpha = alpha * clamp((p.r / Math.max(1, label.radius) - .7) / .3, 0, 1);
  for (let i = 0; i < lines.length; i++) {
    c.fillText(lines[i], p.x, p.y + (i-(lines.length-1)/2)*step - (label.due ? 7 : 0));
  }
  if (label.due) {
    const y = Math.min(label.radius*.71, (lines.length-1)*step/2 + size*.65 + 2);
    c.font = labelFont(Math.min(12, Math.max(10,size-4)));
    c.fillStyle = preferences.dark ? '#ccdaeb' : '#61758d';
    const safeWidth = 2*Math.sqrt(Math.max(1,(label.radius*.87)**2 - (y+4)**2));
    c.fillText(label.due,p.x,p.y+y,Math.max(label.radius,safeWidth));
  }
}

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
// The same unit gradient is scaled and rotated for each reflection.
const glow = c.createRadialGradient(0,0,0,0,0,1);
glow.addColorStop(0, '#fff');
glow.addColorStop(.42, 'rgba(255,255,255,.69)');
glow.addColorStop(1, 'rgba(255,255,255,0)');

function reflection(x,y,width,height,angle,opacity) {
  c.save();
  c.translate(x,y);
  c.rotate(angle);
  c.scale(width,height);
  c.globalAlpha *= Math.min(1, opacity * 1.5) * (preferences.dark ? .48 : 1);
  c.fillStyle = glow;
  c.fillRect(-1,-1,2,2);
  c.restore();
}

function lightPhase(id) {
  const phase = activeSceneTime*1.5*T/(8500+(id*997)%6300) + id*2.4;
  return reduceMotion.matches ? {sway:0,shine:0} : {sway:Math.sin(phase),shine:Math.cos(phase)};
}

const penPath = new Path2D(editBottle.querySelector('path').getAttribute('d'));
function drawEditBubble() {
  if (!editBubble || inside || zoom > .05) return;
  const {x,y} = editBubble;
  editTasks.style.transform = 'translate('+(x-editBubble.r)+'px,'+(y-editBubble.r)+'px)';
  draw(editBubble);
}
function draw(b, note=false, alpha=1, showContent=true) {
  const preview = !note && held?.b === b && held.preview;
  const p = preview || screen(b,note);
  if (p.r < .3 || (b.rise && !b.rise.position)) return;
  c.save();
  path(p.x,p.y,p.r,preview ? preview.shape : b.motion?.active ? b.shape : null);
  const rgb = b.col.map(Math.round).join(',');
  const {x,y,r} = p;
  // Keep the tinted edge visible when a drag compresses the outline or
  // shrinks the bubble into a bottle preview.
  let compression = 0;
  if (!b.edit && preview) {
    compression = clamp(1-r/b.r,0,1);
  } else if (!b.edit && b.motion?.soft) {
    const m = b.motion;
    compression = clamp(1-(m.left+m.right+m.top+m.bottom)/4,0,1);
  }
  const filmRadius = r*(1-.85*compression);
  // Leave the label area clear and concentrate the task color in the film.
  const refract=waves.length && note===inside && !preview && !held?.drag;
  const lx=refract ? clamp(b.motion?.lensX || 0,-.45,.45) : 0;
  const ly=refract ? clamp(b.motion?.lensY || 0,-.45,.45) : 0;
  const film = c.createRadialGradient(x+(.12+lx)*filmRadius,y+(-.04+ly)*filmRadius,0,x,y,filmRadius);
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
    // Soft reflections in local bubble coordinates, clipped to the live outline.
    c.save();
    c.translate(x,y);
    c.scale(r,r);
    reflection(.12,.02,.68,.63,0,.57);
    c.translate(b.lightX || 0, b.lightY || 0);
    c.rotate(.15*sway);
    reflection(.42,-.55,.39+.04*shine,.24+.025*sway,.64,.79+.12*shine);
    reflection(.65,-.36,.14,.085,1.05,.44+.13*sway);
    reflection(-.32,.72,.52,.18+.02*shine,.42,.62-.11*shine);
    c.restore();
  }
  if (held?.b === b && !held.drag) {
    const progress = clamp((performance.now()-held.start)/BUBBLE_EDIT_MS,0,1);
    c.globalAlpha = alpha;
    c.fillStyle = holdTint(b);
    c.beginPath();
    c.arc(x,y,r*progress*Math.max(1,...b.shape),0,T);
    c.fill();
  }
  if (showContent && b.edit) {
    c.globalAlpha = alpha;
    c.translate(x-9,y-9);
    c.scale(.75,.75);
    c.strokeStyle = preferences.dark ? '#d7e6fd' : '#536d8a';
    c.lineWidth = 2;
    c.lineCap = c.lineJoin = 'round';
    c.stroke(penPath);
  } else if (showContent && (!preview || p.r > 16)) {
    drawBubbleLabel(b,p,alpha);
  }
  c.restore();
}

// Follow the deck transition without resetting the bubbles or their drift clocks.
let deckProgress;
function activeSpace(dt) {
  const goal = bottleScroll.inert ? 0 : 1;
  if (deckProgress == null || reduceMotion.matches) deckProgress = goal;
  const before = deckProgress*deckProgress*(3-2*deckProgress);
  deckProgress += clamp(goal-deckProgress, -dt*16.7/320, dt*16.7/320);
  const open = deckProgress*deckProgress*(3-2*deckProgress);
  const reserved = Math.max(0,bottleScroll.offsetHeight-5);
  const height = Math.max(1,h - open*reserved);
  const stretch = height/Math.max(1,h - before*reserved);
  const cornerX = w - carousel.offsetWidth - 4;
  const cornerY = h - carousel.parentElement.offsetHeight + carousel.offsetTop - 4;
  const area = w*height - (w-cornerX)*Math.max(0,height-cornerY) - Math.PI*(EDIT_RADIUS+5)**2;
  return {height,stretch,cornerX,cornerY,area:Math.max(1,area)};
}

function bubbleBase(width,height,area,sum,fill,limit=.44) {
  // Keep room for changing outlines and movement even in a single-bubble scene.
  return Math.min(Math.min(width,height)*limit, Math.sqrt(area*fill/(Math.PI*sum)));
}

function avoidDeckToggle(b,space) {
  const dx=Math.max(0,space.cornerX-b.x), dy=Math.max(0,space.cornerY-b.y);
  const d=Math.hypot(dx,dy);
  if (d>b.r*b.motion.radius) return;
  const ux=d ? dx/d : 0, uy=d ? dy/d : 1;
  const reach=extent(b,ux,uy);
  if (reach>d) {
    bubblePhysics.reflect(b,ux,uy,reach-d);
    b.x-=ux*(reach-d);
    b.y-=uy*(reach-d);
    if (!d) b.y=space.cornerY-reach;
  }
}


function extent(b, ux, uy) {
  if (!b.motion.active) return b.r;
  const {outline,n}=b.motion;
  let max = 0;
  for (let i = 0; i < n; i+=2) {
    max = Math.max(max,outline[i]*ux+outline[i+1]*uy);
  }
  return b.r * max;
}

function placeFreshBubble(b,neighbors,box,radius) {
  // Pick a random starting point with room to grow. Existing bubbles
  // keep their coordinates, including those already restoring their shape.
  const {left,right,top,bottom,rx,ry}=box;
  const r=Math.min(radius,(right-left)/(2*rx),(bottom-top)/(2*ry));
  let best=-Infinity;
  for (let attempt=0;attempt<12;attempt++) {
    const x=left+r*rx+Math.random()*(right-left-2*r*rx);
    const y=top+r*ry+Math.random()*(bottom-top-2*r*ry);
    let room=Infinity;
    for (let j=0;j<neighbors.length;j++) {
      const other=neighbors[j];
      if (other===b || !other.motion) continue;
      const dx=(x-other.x)/rx, dy=(y-other.y)/ry;
      room=Math.min(room,Math.sqrt(dx*dx+dy*dy)-(other.fresh ? other.motion.initialRadius : other.r));
    }
    if (room>best) {
      best=room;
      b.x=x; b.y=y;
      if (room>=r) break;
    }
  }
}

const WATER_SPEED = .36; // CSS pixels per millisecond
const WATER_PUSH = 15; // Unobstructed travel in CSS pixels at the reference radius.
const water = document.createElement('canvas');
// Composite above the tabs and footer without extending the interactive stage.
water.style.cssText='position:fixed;inset:0;width:100%;height:100%;z-index:7;pointer-events:none;display:none';
water.setAttribute('aria-hidden','true');
document.body.append(water);
const waterContext = water.getContext('2d');
let waterPixels, slopes;

// Broad crest and a damped wake. Sample the same travelling profile for
// surface lighting and refraction inside the clipped bubble films.
const wake = Float32Array.from({length:256}, (_,i) =>
  Math.sin(i*.066)*Math.exp(-i/90)*Math.min(1,(256-i)/48));

function startWave(point) {
  if (reduceMotion.matches) return;
  const stage=bubbleStage.getBoundingClientRect();
  const width=window.innerWidth, height=window.innerHeight;
  const cols=Math.ceil(width/6), rows=Math.ceil(height/6);
  if (!waterPixels || water.width!==cols || water.height!==rows) {
    waves.length=0;
    water.width=cols;
    water.height=rows;
    waterPixels=waterContext.createImageData(cols,rows);
    slopes=new Float32Array(cols*rows);
  }
  const distance=new Float32Array(slopes.length);
  const light=new Float32Array(slopes.length);
  let reach=0;
  for (let row=0,k=0;row<rows;row++) {
    const dy=(row+.5)*height/rows-stage.top-point.y;
    for (let col=0;col<cols;col++,k++) {
      const dx=(col+.5)*width/cols-stage.left-point.x;
      const d=Math.hypot(dx,dy);
      distance[k]=d;
      light[k]=1/(1+d/550);
      reach=Math.max(reach,d);
    }
  }
  if (waves.length>=6) waves.shift();
  waves.push({...point,distance,light,reach,front:0,hit:new WeakSet()});
}

function advanceWater(ms) {
  if (!waves.length) return;
  if (reduceMotion.matches || bottleSlide || bottlePull>3) {
    waves.length=0;
    return;
  }
  slopes.fill(0);
  for (let j=waves.length-1;j>=0;j--) {
    const wave=waves[j];
    wave.front+=ms*WATER_SPEED;
    if (wave.front>wave.reach+wake.length) {
      waves.splice(j,1);
      continue;
    }
    for (let k=0;k<slopes.length;k++) {
      const i=wave.front-wave.distance[k];
      if (i>=0 && i<wake.length) slopes[k]+=wake[i|0]*wave.light[k];
    }
  }
}

function drawWater() {
  if (!waves.length) {
    if (water.style.display!=='none') water.style.display='none';
    return;
  }
  const pixels=waterPixels.data;
  for (let k=0;k<slopes.length;k++) {
    const s=slopes[k], i=k*4;
    pixels[i]=pixels[i+1]=pixels[i+2]=s>0 ? 255 : 98;
    pixels[i+3]=Math.min(76,Math.abs(s)*(s>0 ? 95 : 58));
  }
  waterContext.putImageData(waterPixels,0,0);
  if (water.style.display!=='block') water.style.display='block';
}

function applyWater(b,note,dt,unit,rx,ry) {
  const m=b.motion;
  m.lensX=m.lensY=0;
  if (held?.drag || held?.b===b || b.rise || reduceMotion.matches) {
    m.flow=null;
    for (const wave of waves) wave.hit.add(b);
    return;
  }
  if (waves.length) {
    const p=screen(b,note);
    for (const wave of waves) {
      const dx=p.x-wave.x, dy=p.y-wave.y, d=Math.hypot(dx,dy);
      if (d<1) continue;
      const lag=wave.front-d;
      if (lag>=-p.r && !wave.hit.has(b)) {
        wave.hit.add(b);
        // The near side faces the source, opposite the direction of travel.
        bubblePhysics.ripple(b,-dx/d,-dy/d,1/(1+d/900));
        const travel=WATER_PUSH*clamp(Math.sqrt(50/Math.max(1,p.r)),.65,1.4)*unit;
        const flow=m.flow ??= {x:0,y:0};
        flow.x+=travel*dx/d;
        flow.y+=travel*dy/d;
        const limit=Math.max(1,Math.hypot(flow.x,flow.y)/(2*WATER_PUSH*unit));
        flow.x/=limit;
        flow.y/=limit;
      }
      const lens=(wake[Math.floor(lag+p.r*.55)] || 0)*.52/(d*(1+d/850));
      m.lensX+=dx*lens;
      m.lensY+=dy*lens;
    }
  }
  // Store remaining travel so the integral is independent of frame rate.
  if (m.flow) {
    const fraction=1-Math.exp(-dt*.092);
    b.x+=m.flow.x*fraction*rx;
    b.y+=m.flow.y*fraction*ry;
    m.flow.x*=1-fraction;
    m.flow.y*=1-fraction;
    if (Math.hypot(m.flow.x,m.flow.y)<.05*unit) m.flow=null;
  }
}

function layout(arr,t,dt,note,mini=false) {
  if (!arr.length) return;
  const g = geo(), sx = Math.max(1,w-12), sy = Math.max(1,h-12);
  const scale = Math.min(sx,sy), rx = note ? scale/sx : 1, ry = note ? scale/sy : 1;
  const speed = BUBBLE_SPEED[preferences.speed] * DRAG_DEFORMATION_CONFIG.speed;
  const unit = note ? 100/scale : 1;
  const equal = preferences.size === 'equal';
  const ranked = !note && !equal;
  const weights = arr.map((_,i)=>ranked
    ? ACTIVE_PRIORITY_SCALES[Math.min(i, ACTIVE_PRIORITY_SCALES.length-1)]
    : equal ? 1 : 1-.24*i/Math.max(1,arr.length-1));
  // Keep the three-task adjustment only inside an expanded bottle.
  if (note && !mini && !equal && arr.length===3) weights[0]*=.95;
  const sum = weights.reduce((s,v)=>s+v*v,0);
  const space = note ? null : activeSpace(dt);
  const base = note
    ? bubbleBase(86/rx,63/ry,86*63/(rx*ry),sum,.55)
    : bubbleBase(w,space.height,space.area,sum,.50,
        .44 - .12*(1-space.height/h) - (arr.length>1 ? .015 : 0));
  // Contact falls within the bottle's 1.5px stroke, including its curved ends.
  const inset=.4*unit;
  const box = note
    ? {left:5+inset*rx,right:95-inset*rx,top:mini?31:16,bottom:96-inset*ry,bottle:!mini,inset}
    : {left:-SIDE_BLEED,right:w+SIDE_BLEED,top:0,bottom:space.height,
       deckCorner:space.height>space.cornerY ? space : null,
       corner:space.height>space.cornerY ? b=>avoidDeckToggle(b,space) : null};
  Object.assign(box,{rx,ry,unit,fixed:held?.b,dragging:note===inside && !!held?.drag,tolerance:(mini ? .5 : .65)*unit});
  // Include the control in collisions, never in task sizing, priority or speed.
  if (!note && arr === balls && editBubble) arr = [...arr, editBubble];
  // The bottle preview follows the pointer independently of canvas walls.
  // Keep the original size weights and last valid position for cancellation.
  const preview = !note && held?.preview ? held.b : null;
  let dragTarget;
  arr.forEach((b,i)=>{
    if (b === preview) return;
    const target = b.edit ? EDIT_RADIUS : base*weights[i];
    if (!b.motion) {
      if (b.fresh) placeFreshBubble(b,arr,box,target);
      bubblePhysics.start(b).initialRadius=target;
    }
    const motion = b.motion;
    // Deformation still uses relative rank, independent of display size.
    motion.size = b.edit ? 0 : equal || weights.length === 1 ? .5 : 1-i/(weights.length-1);
    const rate = b.fresh ? .09 : note ? .016 : .055;
    b.r += (target-b.r)*(1-Math.exp(-rate*dt));
    if (Math.abs(target-b.r)<.2) b.fresh=false;
    b.col=b.col.map((v,k)=>v+(b.target[k]-v)*Math.min(1,.035*dt));
    if (mini) {
      bubblePhysics.drift(b,dt,speed,unit,rx,ry);
      return;
    }
    // Cache by settled size, independent of drift, contact and zoom.
    const radius = Math.floor(target*(note ? scale/100 : 1));
    if (!b.edit && (b.label?.name !== b.name || b.label.radius !== radius || b.label.due !== b.due)) {
      b.label = { name: b.name, radius, due:b.due, ...bubbleLabel(b.name, radius, b.due) };
    }
    if (!b.edit && note===inside && (!note || arr===notes)) applyWater(b,note,dt,unit,rx,ry);
    const pulling = held?.b===b && held.drag && !reduceMotion.matches;
    const lag = pulling ? clamp(1-(performance.now()-held.lastMove)/150,0,1) : 0;
    const blend = 1-Math.exp(-.16*dt);
    b.lightX = (b.lightX || 0)*(1-blend) - (lag ? .055*blend*lag*Math.tanh(held.vx/7) : 0);
    b.lightY = (b.lightY || 0)*(1-blend) - (lag ? .055*blend*lag*Math.tanh(held.vy/7) : 0);

    if(held?.b===b){
      if(held.drag){
        dragTarget = {
          b, x:note ? (held.x-g.x)/g.sx : held.x,
          y:note ? (held.y-g.y)/g.sy : held.y
        };
      }
      return;
    }
    if (!note && !b.edit) b.y *= space.stretch;
    if (b.glide) {
      b.x += b.glide.x * rx * dt;
      b.y += b.glide.y * ry * dt;
      const decay = Math.exp(-.105*dt);
      b.glide.x *= decay;
      b.glide.y *= decay;
      if (Math.hypot(b.glide.x,b.glide.y)<.005) b.glide=null;
    }
    if (b.edit) {
      // Return before collision resolution so an occupied corner can yield.
      if (motion.lastX === undefined) {
        b.x=w-EDIT_INSET;
        b.y=EDIT_INSET;
      } else if (!box.dragging) {
        const dx=w-EDIT_INSET-b.x, dy=EDIT_INSET-b.y;
        const distance=Math.hypot(dx,dy);
        const step=distance<.1 ? 1 : Math.min(1-Math.exp(-.085*dt),3*dt/distance);
        b.x+=dx*step;
        b.y+=dy*step;
      }
    } else {
      bubblePhysics.drift(b,dt,speed,unit,rx,ry);
    }
  });
  const group = preview ? arr.filter(b=>b!==preview) : arr;
  if (!dragTarget) return bubblePhysics.solve(group,box,dt,mini);

  bubblePhysics.drag(group,box,dt,dragTarget);
}

function bottlePath(g){let X=x=>g.x+x*g.sx,Y=y=>g.y+y*g.sy;c.beginPath();c.moveTo(X(30),Y(14));c.bezierCurveTo(X(30),Y(23),X(5),Y(23),X(5),Y(34));c.lineTo(X(5),Y(88));c.quadraticCurveTo(X(5),Y(96),X(15),Y(96));c.lineTo(X(85),Y(96));c.quadraticCurveTo(X(95),Y(96),X(95),Y(88));c.lineTo(X(95),Y(34));c.bezierCurveTo(X(95),Y(23),X(70),Y(23),X(70),Y(14));c.closePath()}function bottleCap(g) {
  return { x: g.x + 23 * g.sx, y: g.y + 5 * g.sy, width: 54 * g.sx, height: 11 * g.sy };
}

function exitBounds() {
  const cap = bottleCap(geo());
  // Use the width of the bottle body for a diagonal exit, without resizing the lid.
  const extra = Math.max(12,cap.width/3);
  return {...cap, x:cap.x-extra, width:cap.width+2*extra, height:cap.height+12};
}

function crossesCap(from, to) {
  const cap = exitBounds();
  const bottom = cap.y + cap.height;
  if (to.y > bottom) return false;
  if (to.y >= cap.y && to.x >= cap.x && to.x <= cap.x + cap.width) return true;
  if (from.y <= bottom) return false;
  const fraction = (from.y - bottom) / (from.y - to.y);
  const x = from.x + (to.x - from.x) * fraction;
  return x >= cap.x && x <= cap.x + cap.width;
}

let capLabel;
function drawBottleCap(g, bottle, scale) {
  const cap = bottleCap(g);
  const age = bottleFlights.at(-1)?.age;
  let lift = age === undefined ? 0 : Math.sin(Math.PI * Math.min(age / 460, 1));
  for (const b of balls) {
    if (b.rise?.exit && b.rise.bottleId === bottle.id) {
      const t = b.rise.exit.age / REMINDER_EXIT_MS;
      lift = Math.max(lift, Math.sin(Math.PI*clamp((t-.48)/.52,0,1)));
    }
  }
  c.save();
  c.translate(cap.x + cap.width / 2, cap.y + cap.height / 2 - lift * 18);
  c.rotate(lift * -.10);
  if (inside && bottle.id === selectedBottle) {
    editBottle.style.visibility = zoom > .85 && !bottleSlide ? 'visible' : 'hidden';
    editBottle.style.color = bottle.color;
    editBottle.style.transform = 'translate(' + (w/2 + (cap.x + cap.width/2 - w/2)*scale - 22) + 'px,' +
      (h/2*(1-scale) + (cap.y + cap.height/2 - lift*18)*scale - 22) + 'px) rotate(' + (-.10*lift) +
      'rad) scale(' + scale + ') translateX(' + (cap.width/2 - 22) + 'px)';
  }
  c.beginPath();
  c.roundRect(-cap.width / 2, -cap.height / 2, cap.width, cap.height, 4);
  c.fillStyle = mailMode ? (preferences.dark?'#57432e':'#f3dcbc') : preferences.dark ? '#101925' : '#f7f8fb';
  c.fill();
  c.stroke();
  if (zoom > .75) {
    c.globalAlpha = (zoom - .75) * 4;
    c.fillStyle = preferences.dark ? '#f1f6ff' : '#34465f';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '600 16px system-ui';
    const width = Math.max(1, Math.floor((w - 12)*.54 - 80));
    if (capLabel?.name !== bottle.name || capLabel.width !== width) {
      measure.font = c.font;
      const text = ellipsize(visibleText(bottle.name, width), width);
      capLabel = { name: bottle.name, width, text };
    }
    if (cap.width >= width + 76) c.fillText(capLabel.text, 0, 0);
  }
  c.restore();
}

function drawBottlePosition() {
  const now = performance.now();
  if (inside ? bottleSwipe?.axis === 'horizontal' : deckGesture?.drag && !deckGesture.vertical) {
    bottleBarUntil = now + BOTTLE_BAR_MS;
  }
  if (now >= bottleBarUntil || bottlePull || (!inside && bottleScroll.inert)) return;
  let x = w/2, y = h - 12, fraction, position;
  if (inside) {
    const pages=deckPages();
    if (pages.length<2) return;
    fraction = 1 / pages.length;
    position = (pages.findIndex(item => item.id === selectedBottle) - bottleSlide) / (pages.length - 1);
  } else {
    const range = bottleScroll.scrollWidth - bottleScroll.clientWidth;
    if (range <= 0) return;
    const bounds = bottleScroll.getBoundingClientRect();
    x = bounds.left + bounds.width/2 - $('stage').getBoundingClientRect().left;
    y = h - 2;
    fraction = bounds.width / bottleScroll.scrollWidth;
    position = bottleScroll.scrollLeft / range;
  }
  const width = Math.min(88, w * .28);
  const thumb = Math.max(9, width * fraction);
  const fade = reduceMotion.matches ? 1 : Math.min(1, (bottleBarUntil - now) / 230);
  c.save();
  c.fillStyle = '#8096ac';
  c.globalAlpha = .19 * fade;
  c.beginPath();
  c.roundRect(x-width/2, y, width, 2, 1);
  c.fill();
  c.globalAlpha = .68 * fade;
  c.beginPath();
  c.roundRect(x-width/2 + (width-thumb)*clamp(position,0,1), y, thumb, 2, 1);
  c.fill();
  c.restore();
}

function bottle(dt) {
  drawBottlePosition();
  if (!bottleSwipe && !undoSlideFrom) {
    bottlePull *= Math.pow(.80, dt);
    if (bottlePull < .3) bottlePull = 0;
    bottleSlide *= Math.pow(.68, dt);
    if (Math.abs(bottleSlide) < .005 || reduceMotion.matches) bottleSlide = 0;
  }
  if (!zoom) return;
  const selected = deckPages().find(item => item.id === selectedBottle);
  if (!selected) return;
  drawBottlePage(selected, bottleSlide);
  const neighbor = adjacentBottle();
  if (neighbor) drawBottlePage(neighbor, bottleSlide - Math.sign(bottleSlide));
}

function drawBottlePage(selected, offset) {
  const g = geo();
  const scale = 1 - Math.min(.09, bottlePull / h * .45);
  c.save();
  c.translate(w * offset + w/2 * (1-scale), h/2 * (1-scale));
  c.scale(scale,scale);
  bottlePath(g);
  c.fillStyle = selected.color + '20';
  c.fill();
  c.save();
  c.clip();
  bottleScenes.get(selected.id)?.bubbles.forEach(bubble => {
    if (!(held?.b === bubble && held.drag)) draw(bubble, true, 1, zoom > .8);
  });
  if (held?.drag && inside && selected.id===selectedBottle) draw(held.b,true);
  c.restore();
  bottlePath(g);
  c.strokeStyle = selected.color;
  c.lineWidth = 1.5;
  c.stroke();
  drawBottleCap(g, selected, scale);
  if (inside && selected.id === selectedBottle) drawReminderExits(g,selected.id);
  c.restore();
}

// Draw outside the bottle clip so the bubble can pass through the lifted cap.
function drawReminderExits(g,id) {
  const cap = bottleCap(g);
  for (const b of balls) {
    if (!b.rise?.exit || b.rise.bottleId !== id) continue;
    const {source,age} = b.rise.exit;
    const start = screen(source,true);
    const t = Math.max(0,age/REMINDER_EXIT_MS);
    const center = smoothRise(t/.54);
    const travel = smoothRise(t/.68);
    const inflate = smoothRise((t-.43)/.36);
    const leave = smoothRise((t-.59)/.41);
    const neck = Math.min(cap.width*.29,Math.max(start.r,cap.width*.21));
    const r = start.r+(neck-start.r)*center+neck*.62*inflate;
    const x = start.x+(cap.x+cap.width/2-start.x)*center;
    const lip = cap.y + cap.height;
    const y = start.y+(lip-start.y)*travel-(lip+neck*1.62)*leave;
    draw({...source,x,y,r},false,1-smoothRise((t-.8)/.2));
  }
}

function pos(event) {
  const rect = $('stage').getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

const dropPadding = 3;
const dropOffsets = dirs.filter((_,i)=>i%6===0);
function bottleAt(x, y, bounds = bottleScroll.getBoundingClientRect()) {
  if (bottleScroll.inert) return null;
  if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null;
  let nearby = null;
  for (const [id, button] of deckMap()) {
    const svg = button.querySelector('svg');
    const rect = svg.getBoundingClientRect();
    if (x < rect.left-dropPadding || x > rect.right+dropPadding ||
        y < rect.top-dropPadding || y > rect.bottom+dropPadding) continue;
    // Map the fingertip into the bottle's 100 × 100 viewBox, including the
    // highlight transform. Only the glass and lid are drop targets.
    const point = new DOMPoint(100*(x-rect.left)/rect.width, 100*(y-rect.top)/rect.height);
    const insideBottle = p => svg.firstElementChild.isPointInFill(p) || svg.lastElementChild.isPointInFill(p);
    if (insideBottle(point)) return {id, rect};
    // A direct hit on another bottle always wins over this small allowance.
    for (const [dx,dy] of dropOffsets) {
      if (insideBottle(new DOMPoint(point.x+dx*dropPadding*100/rect.width,
                                    point.y+dy*dropPadding*100/rect.height))) {
        nearby = {id, rect};
        break;
      }
    }
  }
  return nearby;
}

// Ignore automatic scrolls when restoring the saved deck position.
function markDeckInput() { deckInputUntil = performance.now() + 700; }
bottleScroll.addEventListener('touchmove', markDeckInput, {passive:true});
bottleScroll.addEventListener('wheel', markDeckInput, {passive:true});
bottleScroll.addEventListener('scroll', () => {
  const now = performance.now();
  if (!inside && (deckGesture?.drag || now < deckInputUntil)) {
    bottleBarUntil = now + BOTTLE_BAR_MS;
    deckInputUntil = now + 180;
  }
});
let deckClickAfter = 0;
let deckGesture = null;
const deckSurface=$('bottle-deck');
const deckStrip=bottleScroll.querySelector('.deck-strip');
deckSurface.addEventListener('pointerdown', event => {
  if (gesture || held || !event.isPrimary || event.button !== 0) return;
  const onCarousel=carousel.contains(event.target);
  if (inside || (bottleScroll.inert && !onCarousel) || deckGesture) return;
  deckGesture = { onCarousel, id: event.pointerId, x: event.clientX, y:event.clientY, offset: bottleScroll.scrollLeft, lastX: event.clientX, time: event.timeStamp, velocity: 0 };
});
deckSurface.addEventListener('pointermove', event => {
  const g = deckGesture;
  if (!g || g.id !== event.pointerId || !(event.buttons & 1)) return;
  const distance = event.clientX - g.x;
  const vertical=event.clientY-g.y;
  if (!g.drag && Math.max(Math.abs(distance),Math.abs(vertical))<8) return;
  if (!g.drag) {
    g.vertical=Math.abs(vertical)>Math.abs(distance);
    g.drag = true;
    deckSurface.setPointerCapture(event.pointerId);
    bottleScroll.classList.add('dragging');
  }
  if (g.onCarousel) {
    if (!reduceMotion.matches && !g.vertical) carousel.style.transform='translateX('+8*Math.tanh(distance/26)+'px)';
    return;
  }
  if (g.vertical) {
    if (!reduceMotion.matches) {
      g.pull=48*Math.tanh(vertical/65);
      deckStrip.style.transform='translateY('+g.pull+'px)';
      deckStrip.style.opacity=1-Math.abs(g.pull)/74;
    }
    return;
  }
  const elapsed = event.timeStamp - g.time;
  if (elapsed > 0) g.velocity = (g.lastX - event.clientX) / elapsed;
  g.lastX = event.clientX;
  g.time = event.timeStamp;
  bottleScroll.scrollLeft = g.offset - distance;
});
function endDeckGesture(event) {
  const g = deckGesture;
  if (g?.id !== event.pointerId) return;
  if (event.type === 'lostpointercapture' && event.target !== deckSurface) return;
  if (g.drag) {
    if (g.onCarousel) {
      const dx=event.clientX-g.x,dy=event.clientY-g.y;
      const transform=carousel.style.transform;
      carousel.style.removeProperty('transform');
      if (transform && !reduceMotion.matches) carousel.animate([{transform},{transform:'none'}],{duration:250,easing:'ease-out'});
      if (event.type==='pointerup') {
        if (g.vertical && Math.abs(dy)>=18) switchDeck(!mailMode,Math.sign(dy));
        else if (!g.vertical && Math.abs(dx)>=14) stepCarousel(-Math.sign(dx));
      }
    } else if (g.vertical) {
      const dy=event.clientY-g.y;
      deckStrip.style.removeProperty('transform');
      deckStrip.style.removeProperty('opacity');
      if (event.type==='pointerup' && Math.abs(dy)>=18) switchDeck(!mailMode,Math.sign(dy));
      else if (g.pull) settleDeck(g.pull);
    } else if (event.type === 'pointerup' && event.pointerType !== 'mouse' && event.timeStamp - g.time < 80) {
      const distance = clamp(g.velocity * 140, -bottleScroll.clientWidth, bottleScroll.clientWidth);
      bottleScroll.scrollBy({ left: distance, behavior: 'smooth' });
    }
    deckClickAfter = performance.now() + 250;
    markDeckInput();
    bottleScroll.classList.remove('dragging');
  }
  deckGesture = null;
}
deckSurface.addEventListener('pointerup', endDeckGesture);
deckSurface.addEventListener('pointercancel', endDeckGesture);
deckSurface.addEventListener('lostpointercapture', endDeckGesture);

const depositLabel = $('deposit-label');
let highlightedBottle = null;
function highlightBottle(id) {
  if (highlightedBottle === id) return;
  deckMap().get(highlightedBottle)?.classList.remove('drop-target');
  highlightedBottle = id;
  const target = deckMap().get(id);
  bottleScroll.classList.toggle('targeting', !!target);
  target?.classList.add('drop-target');
  depositLabel.hidden = !target;
  if (!target) return;
  depositLabel.textContent = mailMode ? uiDate(calendarHistory.date(id),'detail') : target.querySelector('.bottle-tag').textContent;
  const stage = bubbleStage.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  depositLabel.style.left = clamp(rect.left-stage.left+(rect.width-depositLabel.offsetWidth)/2,0,stage.width-depositLabel.offsetWidth)+'px';
  depositLabel.style.top = Math.max(0,rect.top-stage.top-68-depositLabel.offsetHeight)+'px';
}

const depositShrinkMs = 240;
function scrollDeckDuringDrag(dt) {
  if (inside || bottleScroll.inert || !held?.drag) return;
  const bounds = bottleScroll.getBoundingClientRect();
  const { clientX, clientY } = held;
  // Once selected, keep the preview and edge scrolling through the side
  // controls. Only the visible glass or lid can accept the actual drop.
  const inDeck = held.preview
    ? clientY >= bounds.top-10 && clientY <= bounds.bottom+10
    : clientY >= bounds.top && clientY <= bounds.bottom &&
      clientX >= bounds.left - 36 && clientX <= bounds.right + 12;
  if (inDeck) {
    bottleBarUntil = performance.now() + BOTTLE_BAR_MS;
    scrollDeckAtEdge(clientX, bounds, dt, held);
  } else held.edgeDirection = 0;
  const target = bottleAt(clientX, clientY, bounds);
  highlightBottle(target?.id ?? null);
  // Keep the preview small between bottles without accepting a drop in the gap.
  if (!target && !(held.preview && inDeck)) {
    held.preview = null;
    held.previewProgress = 0;
    return;
  }
  const rect = target?.rect, b = held.b;
  const t = reduceMotion.matches ? 1 : Math.min(1,(held.previewProgress || 0)+dt*16.7/depositShrinkMs);
  held.previewProgress = t;
  const mix = t*t*(3-2*t);
  const x = clamp(rect ? held.x + rect.left + rect.width/2 - clientX : held.x, 18, w-18);
  const y = held.y + bounds.top - clientY - 40;
  const follow = reduceMotion.matches ? 1 : 1-Math.exp(-.48*dt);
  const px = held.preview && t===1 ? held.preview.x+(x-held.preview.x)*follow : b.x+(x-b.x)*mix;
  let shape = null;
  if (t<1 && b.motion?.active) {
    shape = held.preview?.shape ?? new Float32Array(b.shape.length);
    for (let i=0;i<shape.length;i++) shape[i]=b.shape[i]+(1-b.shape[i])*mix;
  }
  held.preview = {x:px, y:b.y+(y-b.y)*mix, r:b.r+(16-b.r)*mix, shape};
}

function scrollDeckAtEdge(clientX, bounds, dt, deposit = null) {
  const edge = deposit ? (clientX < bounds.left + bounds.width/2 ? 31 : 18) : 32;
  const speed = clientX < bounds.left + edge ? -clamp((bounds.left + edge - clientX) / edge, 0, 1)
    : clientX > bounds.right - edge ? clamp((clientX - bounds.right + edge) / edge, 0, 1) : 0;
  // Allow a drop on the outer bottles before scrolling. Reordering stays immediate.
  if (deposit) {
    const direction = Math.sign(speed);
    if (direction !== deposit.edgeDirection) {
      deposit.edgeDirection = direction;
      deposit.edgeTime = 0;
    }
    if (!direction) return;
    deposit.edgeTime += dt * 16.7;
    if (deposit.edgeTime < (direction < 0 ? 140 : 180)) return;
  }
  if (speed) {
    const delta = speed * (deposit ? 4 : 8) * dt;
    bottleScroll.scrollLeft += Math.sign(delta) * Math.max(1,Math.abs(delta));
  }
}

function endCanvasDrag() {
  clearTimeout(held?.timer);
  held = null;
  highlightBottle(null);
  bottleScroll.classList.remove('dragging');
}


function popScale(age) {
  const {shrinkDurationMs,expandDurationMs,shrinkScale,expandScale}=BURST_CONFIG;
  if (age<shrinkDurationMs) {
    const t=age/shrinkDurationMs;
    return 1-(1-shrinkScale)*t*t;
  }
  const t=Math.min(1,(age-shrinkDurationMs)/expandDurationMs);
  return shrinkScale+(expandScale-shrinkScale)*t*(2-t);
}

function drawPoppingBubble(b) {
  const scale=popScale(b.age);
  if (!scale) return;
  c.save();
  c.translate(b.x,b.y);
  c.scale(scale,scale);
  c.translate(-b.x,-b.y);
  draw(b,false,1,b.age<BURST_CONFIG.shrinkDurationMs);
  c.restore();
}

function snapshotBurst(b,note) {
  const active=BURST_CONFIG.preserveBurstShape && !!b.motion?.active;
  return {...b,...screen(b,note),shape:active ? b.shape.slice() : null,
    motion:{active},age:0,started:performance.now()};
}

function stopCelebration() {
  celebrations.stop();
  for (const burst of pops) burst.finishing = false;
}
window.addEventListener('pagehide', stopCelebration);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCelebration();
});

function pop(b) {
  const record = records.find(task => task.id === b.id);
  if (!record) return;
  const burst = snapshotBurst(b,inside);
  pops.push(burst);
  held = null;
  burst.finishing = tab === 'bubble' && !inside && record.status === 'active' && balls.length === 1;
  if (burst.finishing && editBubble) {
    pops.push(snapshotBurst(editBubble,false));
  }
  change(record, 'done');
}

// Emit droplets from the captured midpoint quadratic outline.
function burstPoint(b,t,r) {
  if (!b.shape) return [r*Math.cos(T*t),r*Math.sin(T*t)];
  const u=t*48+.5, i=Math.floor(u), f=u-i;
  const k=i%48, prev=(k+47)%48, next=(k+1)%48;
  const a=.5*(1-f)**2, d=.5*f*f;
  const left=a*b.shape[prev], mid=(1-a-d)*b.shape[k], right=d*b.shape[next];
  return [0,1].map(axis=>r*(left*dirs[prev][axis]+mid*dirs[k][axis]+right*dirs[next][axis]));
}

function makeAfterglow(b) {
  const cfg=BURST_CONFIG, r=b.r*cfg.expandScale;
  const particles=[];
  for (let i=0;i<cfg.particleCount;i++) {
    const t=(i+Math.random())/cfg.particleCount;
    const [x,y]=burstPoint(b,t,r);
    const distance=cfg.particleLeadMin+Math.random()*(cfg.particleLeadMax-cfg.particleLeadMin);
    const lead=distance/(Math.hypot(x,y)||1);
    const radius=cfg.particleRadiusMin+Math.random()*(cfg.particleRadiusMax-cfg.particleRadiusMin);
    particles.push({x,y,dx:x*lead,dy:y*lead,
      radius:radius*cfg.particleSizeMultiplier});
  }
  return {x:b.x,y:b.y,color:css(b.col),particles};
}

function drawAfterglow(effect,t) {
  const seconds=t*BURST_CONFIG.afterglowDurationMs/1000;
  const scale=1+.82*(1-Math.exp(-3.7*seconds));
  const travel=1-(1-t)**5, fade=(1-t)**1.6;
  c.save();
  c.translate(effect.x,effect.y);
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

function drawBursts(now) {
  const cfg=BURST_CONFIG, duration=cfg.shrinkDurationMs+cfg.expandDurationMs;
  if (pops.length) pops=pops.filter(b=>{
    if (b.removed) {
      b.started ??= now;
      const t=Math.min(1,(now-b.started)/500);
      if (t>=1 || b.sourceBottle !== (inside ? selectedBottle : null) || reduceMotion.matches || (inside ? notes : balls).some(item=>item.id===b.id)) return false;
      const scale=1-t*t*(3-2*t);
      c.save();
      c.translate(b.x,b.y);
      c.scale(scale,scale);
      c.translate(-b.x,-b.y);
      draw(b,false,Math.min(1,(1-t)*4));
      c.restore();
      return true;
    }
    b.age=Math.max(0,now-b.started);
    if (b.age<duration) {
      drawPoppingBubble(b);
      return true;
    }
    if (!b.edit && b.age<duration+cfg.afterglowDurationMs) finishPop(b,duration);
    return false;
  });
  if (afterglows.length) afterglows=afterglows.filter(effect=>{
    const t=(now-effect.started)/cfg.afterglowDurationMs;
    if (t>=1) return false;
    drawAfterglow(effect,t);
    return true;
  });
}

function finishPop(b,duration) {
  const effect=makeAfterglow(b);
  effect.started=b.started+duration;
  afterglows.push(effect);
  if (b.finishing && preferences.effects) {
    const rect = $('stage').getBoundingClientRect();
    celebrations.play({x:rect.left+b.x,y:rect.top+b.y});
  }
}

const bubbleStage = $('stage');
let capSwipeMoved = false;
// Safari can start viewport rubber-banding before a pointer move is delivered.
// Keep this local to the stage so editor lists and text fields still scroll.
bubbleStage.addEventListener('touchmove', event => {
  if (inside && event.cancelable) event.preventDefault();
}, {passive:false});

function moveBottleSwipe(event) {
  const swipe = bottleSwipe;
  const dy = event.clientY - swipe.y;
  const dx = event.clientX - swipe.x;
  // A sideways start can still become a downward dismissal. Once pulling
  // down, never expose another bottle during the same gesture.
  const sideways = Math.abs(dx);
  if (swipe.cap && Math.hypot(dx,dy)>9) capSwipeMoved = true;
  if (swipe.axis !== 'down' && dy > 9 && dy >= sideways * .8) {
    swipe.axis = 'down';
    bottleBarUntil = 0;
    bottleSlide = 0;
  } else if (!swipe.cap && !swipe.axis && sideways > 20 && sideways > Math.abs(dy) * 1.6) {
    swipe.axis = 'horizontal';
  }
  if (swipe.axis === 'horizontal') {
    bottleBarUntil = performance.now() + BOTTLE_BAR_MS;
    bottleSlide = clamp(dx / w, -1, 1);
    if (!adjacentBottle()) bottleSlide = 0;
  }
  if (swipe.axis === 'down') bottlePull = clamp(dy, 0, h * .65);
}

function holdTint(b) {
  return 'rgba('+b.col.map(Math.round).join(',')+',.42)';
}
function editHeldBubble(press) {
  if (held !== press || press.drag) return;
  endCanvasDrag();
  if (inside && mailMode) {
    consumeEditorPress(press.id);
    return openMail(selectedBottle);
  }
  const task = records.find(item => item.id === press.b.id);
  if (!task || document.hidden || tab !== 'bubble' || editingData()) return;
  consumeEditorPress(press.id);
  showTaskEditor(task, cv, null, taskBubbleOrigin(press.b));
}
function taskBubbleOrigin(bubble) {
  const {x,y,r} = screen(bubble,inside);
  const rect = bubbleStage.getBoundingClientRect();
  return {
    left:rect.left+x-r, top:rect.top+y-r, width:2*r, height:2*r, tint:holdTint(bubble)
  };
}
bubbleStage.onpointerdown = event => {
  if (!event.isPrimary || event.button !== 0 || !taskEdit.hidden) return;
  const cap = editBottle.contains(event.target);
  if (cap) capSwipeMoved = false;
  if (event.target !== cv && !(inside && (cap || event.target === bubbleStage))) return;
  if (gesture || held || deckGesture || bottleSwipe || bottleSlide || bottlePull > 3 || Math.abs(zoom - Number(inside)) > .08) return;
  const point = pos(event);
  const bubble = event.target === cv && [...(inside ? notes : balls)].reverse().find(item => {
    const visible = screen(item, inside);
    if (item.rise && !item.rise.position) return false;
    const dx = point.x - visible.x, dy = point.y - visible.y;
    const angle = ((Math.atan2(dy, dx) / T * 48) % 48 + 48) % 48;
    const k=Math.floor(angle), fraction=angle-k;
    const radius=item.shape[k]*(1-fraction)+item.shape[(k+1)%48]*fraction;
    return Math.hypot(dx, dy) < visible.r * radius;
  });
  if (!bubble) {
    if (!cap) startWave(point);
    if (inside && event.button === 0) {
      bottleSwipe = {id:event.pointerId, x:event.clientX, y:event.clientY, point, cap};
      (cap ? editBottle : event.target).setPointerCapture(event.pointerId);
    }
    return;
  }
  if (bubble.rise) {
    const {x,y} = screen(bubble,false);
    Object.assign(bubble,{x,y});
    delete bubble.rise;
  }
  held = { b: bubble, start: performance.now(), sx: point.x, sy: point.y, ...point, drag: false, id: event.pointerId };
  held.timer = setTimeout(editHeldBubble, BUBBLE_EDIT_MS, held);
  cv.setPointerCapture(event.pointerId);
};
bubbleStage.onpointermove = event => {
  if (bottleSwipe?.id === event.pointerId) return moveBottleSwipe(event);
  if (held?.id !== event.pointerId) return;
  const point = pos(event);
  if (inside && crossesCap(held, point)) held.reachedCap = true;
  const now = performance.now();
  const speed = 16.7 / Math.max(8, now - (held.lastMove ?? held.start));
  held.lastMove = now;
  held.vx = (point.x - held.x) * speed;
  held.vy = (point.y - held.y) * speed;
  Object.assign(held, point, { clientX: event.clientX, clientY: event.clientY });
  if (!held.drag && Math.hypot(point.x - held.sx, point.y - held.sy) >= BUBBLE_DRAG_PX) {
    clearTimeout(held.timer);
    held.drag = true;
    if (!inside) bottleScroll.classList.add('dragging');
  }
};
bubbleStage.onpointerup = event => {
  if (bottleSwipe?.id === event.pointerId) {
    moveBottleSwipe(event);
    const swipe = bottleSwipe;
    bottleSwipe = null;
    if (swipe.axis === 'horizontal') {
      const neighbor = adjacentBottle();
      if (neighbor && Math.abs(bottleSlide * w) >= clamp(w * .2, 48, 90)) {
        const offset = bottleSlide - Math.sign(bottleSlide);
        open(true, neighbor.id);
        bottleSlide = offset;
      }
    } else if (bottlePull >= clamp(h * .16, 56, 110)) open(false);
    return;
  }
  if (held?.id !== event.pointerId) return;
  const drag = held, point = pos(event);
  const dx = point.x - drag.sx, dy = point.y - drag.sy;
  if (!drag.drag && Math.hypot(dx,dy) < BUBBLE_DRAG_PX) {
    if (performance.now() - drag.start >= BUBBLE_EDIT_MS) {
      editHeldBubble(drag);
      expireEditorPress();
      return;
    }
    endCanvasDrag();
    if (inside && mailMode) return openMail(selectedBottle);
    return pop(drag.b);
  }
  const record = records.find(task => task.id === drag.b.id);
  const destination = inside ? null : bottleAt(event.clientX, event.clientY)?.id ?? null;
  endCanvasDrag();
  if (inside && mailMode) {
    if (dy<=-24 && (drag.reachedCap || crossesCap(drag,point))) {
      const mail=mailFor(selectedBottle);
      const before=taskSnapshot();
      releaseReservation(mail,drag.b.id,true);
      commitMail(before);
    }
    return;
  }
  if (!record) return;
  const cap = inside ? exitBounds() : null;
  if (inside && dy <= -24 && point.y <= cap.y + cap.height &&
      (drag.reachedCap || crossesCap(drag, point))) {
    returnFromBottle(record, drag.b, point, bottleCap(geo()));
  } else {
    if (!inside && destination !== null) {
      if (mailMode) {
        if (!depositMail(record,destination)) return;
      } else change(record, 'jar', destination);
      animateBottleDeposit(record, drag.b, drag.preview || point, destination);
    } else if (drag.drag && performance.now()-drag.lastMove < 90 &&
               !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const scale = inside ? 100/Math.max(1,Math.min(w-12,h-12)) : 1;
      const gain = scale * Math.min(.16, 1.2/Math.max(1,Math.hypot(drag.vx,drag.vy)));
      drag.b.glide = {x:drag.vx*gain, y:drag.vy*gain};
    }
  }
};
bubbleStage.onpointercancel = bubbleStage.onlostpointercapture = event => {
  if (bottleSwipe?.id === event.pointerId) bottleSwipe = null;
  if (held?.id === event.pointerId) endCanvasDrag();
};
cv.oncontextmenu = event => event.preventDefault();


function animateBottleDeposit(record, bubble, point, destination) {
  const thumbnail = deckMap().get(destination);
  if (!thumbnail || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const stage = $('stage');
  const canvas = $('stage').getBoundingClientRect();
  const bottle = thumbnail.getBoundingClientRect();
  const x = bottle.left - canvas.left + bottle.width / 2 - point.x;
  const y = bottle.top - canvas.top + 10 - point.y;
  const size = clamp((point.r ?? bubble.r) * 2, 24, 96);
  const startScale = point.r ? 2*point.r/size : 1;
  const incoming = document.createElement('div');
  incoming.className = 'bottle-incoming';
  incoming.setAttribute('aria-hidden', 'true');
  const label = point.r ? null : bubbleLabel(record.name, size/2);
  if (label) incoming.textContent = label.lines.join('\n');
  Object.assign(incoming.style, {
    left: (point.x - size / 2) + 'px', top: (point.y - size / 2) + 'px',
    width: size + 'px', height: size + 'px', fontSize: label ? label.size + 'px' : '',
    backgroundImage: 'radial-gradient(ellipse at 70% 24%, #ffffffcf, transparent 33%), radial-gradient(circle, #ffffff9c, transparent 72%)',
    borderColor: css(bubble.col), backgroundColor: 'rgba(' + bubble.col.join(',') + ',.65)',
  });
  stage.append(incoming);
  thumbnail.classList.add('depositing');
  clearTimeout(thumbnail.depositTimer);
  thumbnail.depositTimer = setTimeout(() => thumbnail.classList.remove('depositing'), 690);
  incoming.animate([
    { transform: 'scale(' + startScale + ')', opacity: 1 },
    { transform: 'translate(' + x + 'px,' + (y - 26) + 'px) scale(.66)', opacity: 1, offset: .32 },
    { transform: 'translate(' + x + 'px,' + (y + 21) + 'px) scale(.24)', opacity: .85, offset: .76 },
    { transform: 'translate(' + x + 'px,' + (y + 34) + 'px) scale(.13)', opacity: 0 },
  ], { duration: 570, easing: 'ease-in-out' }).finished.then(() => incoming.remove(), () => incoming.remove());
  thumbnail.animate([
    { transform: 'none' },
    { transform: 'translateY(3px) scale(1.06,.94)', offset: .48 },
    { transform: 'translateY(-2px) scale(.98,1.03)', offset: .72 },
    { transform: 'none' },
  ], { duration: 360, delay: 330, easing: 'ease-out' });
}


let bottleFlights = [];

function returnFromBottle(record, bubble, point, cap) {
  const source = screen(bubble, true);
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

// A tiny SVG moves only a fraction of a pixel per frame. Batch its layout
// reads, then paint changed attributes at 15 Hz. Expanded scenes run at RAF.
const previewInterval=1000/15;
let previewElapsed=0, previewRemainder=0;
const visiblePreviews=[];
function updateBottleScenes(ms,dt) {
  const neighborId=adjacentBottle()?.id;
  const deckVisible=!bottleScroll.inert && zoom<1;
  previewElapsed=deckVisible ? previewElapsed+ms : 0;
  if (!deckVisible) previewRemainder=0;
  const refresh=previewElapsed+previewRemainder>=previewInterval;
  if (!refresh && !zoom) return;
  const bounds=refresh && bottleScroll.getBoundingClientRect();
  const previewDt=Math.min(previewElapsed,100)/16.7;
  if (refresh) {
    previewRemainder=(previewElapsed+previewRemainder)%previewInterval;
    previewElapsed=0;
  }
  visiblePreviews.length=0;
  for (const [id,scene] of bottleScenes) {
    const expanded=zoom>0 && (id===selectedBottle || id===neighborId);
    if (expanded) {
      scene.time+=ms;
      layout(scene.bubbles,scene.time,dt,true);
    }
    if (!bounds || !scene.bubbles.length) continue;
    const button=deckMap().get(id);
    const rect=button?.getBoundingClientRect();
    const visible=rect && rect.right>=bounds.left && rect.left<=bounds.right;
    if (scene.previewVisible!==visible) {
      scene.previewVisible=visible;
      button?.classList.toggle('preview-visible',Boolean(visible));
    }
    if (!visible) continue;
    if (!expanded) layout(scene.bubbles,scene.time,previewDt,true,true);
    visiblePreviews.push(scene);
  }
  for (const scene of visiblePreviews) {
    for (const bubble of scene.bubbles) {
      const oval=bubble.miniature;
      if (!oval) continue;
      const radius=Math.min(10,bubble.r*.44);
      const rx=radius*(bubble.shape[0]+bubble.shape[24])/2;
      const ry=radius*.64*(bubble.shape[12]+bubble.shape[36])/2;
      const x=mailMode ? 50+(bubble.x-50)*.79 : bubble.x;
      // Map only the miniature into the space below the label.
      const y=clamp(60+(bubble.y-31)*.52,60+ry,94-ry);
      const transform='translate('+x.toFixed(1)+' '+y.toFixed(1)+') scale('+rx.toFixed(2)+' '+ry.toFixed(2)+')';
      if (oval.lastTransform!==transform) {
        oval.setAttribute('transform',transform);
        oval.lastTransform=transform;
      }
      const color=css(bubble.col);
      if (oval.lastColor!==color) {
        oval.style.color=color;
        oval.lastColor=color;
      }
    }
  }
}

function frame(t){requestAnimationFrame(frame);let ms=Math.min(34,Math.max(1,t-last||16.7)),dt=ms/16.7;last=t;if(document.hidden)return;scrollListDuringDrag(dt);
  const paused=tab!=='bubble'||mailEditor.open||memoSheet.open||!$('bottle-modal').hidden;
  if (paused || editingTask?.bubbleOrigin) {
    waves.length=0;
    drawWater();
    if (paused) return;
  }
  // Clear the hold indicator once, then preserve the scene until the editor closes.
  if (editingTask?.bubbleOrigin) {
    if (editingTask.frozenWidth === w && editingTask.frozenHeight === h) return;
    Object.assign(editingTask, {frozenWidth:w, frozenHeight:h});
  }
  playMailArrival(ms);
  advanceWater(ms);
  scrollDeckDuringDrag(dt);zoom+=(Number(inside)-zoom)*.13*dt;if(Math.abs(zoom-Number(inside))<.001)zoom=Number(inside);activeSceneTime+=ms;if(zoom<1)layout(balls,activeSceneTime,dt,false);updateReminderFlights(ms);updateBottleScenes(ms,dt);c.clearRect(canvasLeft,0,canvasWidth,h);$('bottle-deck').style.opacity=1-zoom;if(zoom<1){balls.forEach(b=>{if(!(held?.b===b&&held.drag))draw(b,false,1-zoom)});if(!balls.length&&!pops.length){c.save();c.globalAlpha=1-zoom;c.fillStyle='#89aaa0';c.textAlign='center';c.font='20px system-ui';c.fillText(tr('All clear'),w/2,h*.43);c.restore()}}drawEditBubble();bottle(dt);drawBottleFlights(ms);if(held?.drag&&!inside)draw(held.b,false);drawBursts(t);
  drawMailArrival();
  drawWater();
}
resize();
sync();
checkSchedules();
offerBadgePermission();
requestAnimationFrame(frame);

if ('serviceWorker' in navigator) {
  const workers = navigator.serviceWorker;
  if (typeof appWindow.navigator.setAppBadge === 'function') {
    workers.ready.then(registration => registration.periodicSync?.register(
      'reset-badge', {minInterval: 60*60*1000}
    )).catch(() => {}); // Optional, subject to browser permission.
  }
  let controller = workers.controller;
  let pendingReload = false;
  let reloadTimer;
  let checking = false;

  function applyUpdate() {
    clearTimeout(reloadTimer);
    if (!pendingReload || document.hidden) return;
    // Wait for drafts, dialogs and storage transactions before replacing this page.
    const busy = root.inert || resetInFlight || selecting || gesture || held || taskDrag ||
      document.querySelector('dialog[open], .overlay:not([hidden]), input:focus, textarea:focus, :active:not(html,body,#app)') ||
      $('input').value || document.querySelector('.entry-toggle.has-options, .inline-entry.has-options');
    if (busy) {
      reloadTimer = setTimeout(applyUpdate, 1000);
      return;
    }
    pendingReload = false;
    appWindow.location.reload();
  }

  function checkController() {
    if (workers.controller && workers.controller !== controller) {
      // The first install claims the already current page.
      if (controller) pendingReload = true;
      controller = workers.controller;
    }
    if (pendingReload) applyUpdate();
  }

  async function checkUpdate() {
    if (document.hidden) return;
    checkController();
    if (checking) return;
    checking = true;
    try {
      const registration = await workers.register('./sw.js', { updateViaCache: 'none' });
      if (registration.active && !registration.installing) await registration.update();
    } catch (error) {
      if (navigator.onLine) console.warn('PopTask update check failed', error);
    } finally {
      checking = false;
    }
  }

  workers.addEventListener('controllerchange', checkController);
  window.addEventListener('pageshow', checkUpdate);
  window.addEventListener('online', checkUpdate);
  document.addEventListener('visibilitychange', checkUpdate);
  checkUpdate();
}
