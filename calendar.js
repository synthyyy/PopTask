'use strict';

function createCalendar(getLive, editTask, wrapRow) {
  const byId = id => document.getElementById(id);
  const {key, date, totals} = calendarHistory;
  const days = byId('calendar-days');
  const list = byId('calendar-completed');
  let today, selected, live, monthVersion = 0, detailVersion = 0;
  const visible = () => !byId('calendar').hidden;

  function clock() {
    const now = new Date();
    const day = key(now);
    if (day === today) return;
    byId('calendar-icon-day').textContent = now.getDate();
    if (!selected || selected === today) selected = day;
    today = day;
    if (visible()) refresh();
  }

  function showDetails(result, error = false) {
    list.inert = false;
    list.replaceChildren();
    if (!result.count) {
      const empty = document.createElement('p');
      empty.className = 'empty';
      empty.textContent = error ? tr('History unavailable') : result.total ? tr('No completed tasks') : tr('No records');
      list.append(empty);
      return;
    }
    for (const task of result.completed) {
      const row = document.createElement('button');
      row.type = 'button';
      row.dataset.id = task.id;
      row.setAttribute('aria-label', tr('Edit completed task: ') + task.name);
      const day = selected;
      row.onclick = () => editTask(day, task, row);
      row.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m7.5 12 3 3 6-6"/></svg>';
      row.append(document.createTextNode(task.name));
      list.append(wrapRow(day, task, row));
    }
  }

  async function select(day) {
    const version = ++detailVersion;
    selected = day;
    list.inert = true;
    calendarMail(day);
    byId('calendar-date').textContent = uiDate(date(day), 'full');
    for (const cell of days.children) cell.setAttribute('aria-pressed', cell.dataset.day === day);
    try {
      const result = await calendarHistory.details(day, live);
      if (version === detailVersion && visible()) showDetails(result);
    } catch (error) {
      if (version !== detailVersion || !visible()) return;
      const current = live.get(day) ?? new Map();
      showDetails({...totals(current), completed:[...current.values()].filter(Boolean)}, true);
    }
  }

  async function refresh() {
    if (!visible()) return;
    const version = ++monthVersion;
    live = getLive();
    const prefix = selected.slice(0,7);
    const first = date(prefix+'-01');
    const size = new Date(first.getFullYear(), first.getMonth()+1, 0).getDate();
    byId('calendar-month').textContent = uiDate(first, 'month');
    const fragment = document.createDocumentFragment();
    for (let number=1; number<=size; number++) {
      const day = prefix+'-'+String(number).padStart(2,'0');
      const button = document.createElement('button');
      button.dataset.day = day;
      button.setAttribute('aria-label', uiDate(date(day), 'full'));
      if (number === 1) button.style.gridColumnStart = first.getDay()+1;
      if (day === today) button.setAttribute('aria-current', 'date');
      if (day > today) button.className = 'future';
      const circle = document.createElement('span');
      circle.textContent = number;
      if (mailFor(day)) {
        button.classList.add('has-mail');
        button.setAttribute('aria-label',button.getAttribute('aria-label')+', '+mailText('Bottle Mail','ボトルメール'));
      }
      button.append(circle);
      button.onclick = () => select(day);
      fragment.append(button);
    }
    days.replaceChildren(fragment);
    const detail = select(selected);
    let rows;
    try {
      rows = await calendarHistory.month(prefix, live);
    } catch {
      rows = new Map([...live].map(([day,items])=>[day,totals(items)]));
    }
    if (version !== monthVersion || !visible()) return;
    for (const button of days.children) {
      const row = rows.get(button.dataset.day);
      if (!row?.count) continue;
      button.classList.add('recorded');
      button.setAttribute('aria-label', button.getAttribute('aria-label') + (isJapanese() ? '、完了' + row.count + '件' : ', completed tasks: ' + row.count));
    }
    await detail;
  }

  function navigate(offset) {
    const d = date(selected);
    d.setMonth(d.getMonth()+offset, 1);
    selected = key(d).slice(0,7) === today.slice(0,7) ? today : key(d);
    refresh();
  }
  byId('prev-month').onclick = () => navigate(-1);
  byId('next-month').onclick = () => navigate(1);
  clock();
  return {clock, refresh, show() { byId('calendar').scrollTop = 0; selected = today; return refresh(); }};
}
