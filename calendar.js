'use strict';

function createCalendar(getLive, editTask, wrapRow) {
  const byId = id => document.getElementById(id);
  const {key, date, totals} = calendarHistory;
  const monthFormat = new Intl.DateTimeFormat('en-US', {month:'long',year:'numeric'});
  const fullFormat = new Intl.DateTimeFormat('en-US', {dateStyle:'long'});
  const days = byId('calendar-days');
  const list = byId('calendar-completed');
  let today, selected, live, monthVersion = 0, detailVersion = 0;
  const visible = () => !byId('calendar').hidden;
  const percent = rate => Math.round(rate*100) + '%';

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
    byId('calendar-percent').textContent = result.total ? percent(result.rate) : '';
    byId('calendar-progress').hidden = !result.total;
    byId('calendar-fill').style.width = (result.rate || 0)*100 + '%';
    byId('calendar-count').textContent = result.count + '/' + result.total;
    list.inert = false;
    list.replaceChildren();
    if (!result.count) {
      const empty = document.createElement('p');
      empty.className = 'empty';
      empty.textContent = error ? 'History unavailable' : result.total ? 'No completed tasks' : 'No records';
      list.append(empty);
      return;
    }
    for (const task of result.completed) {
      const row = document.createElement('button');
      row.type = 'button';
      row.dataset.id = task.id;
      row.setAttribute('aria-label', 'Edit completed task: ' + task.name);
      const day = selected;
      row.onclick = () => editTask(day, task, row);
      row.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m7.5 12 3 3 6-6"/></svg>';
      row.append(document.createTextNode(task.name));
      list.append(wrapRow(day, task, row));
    }
  }

  async function select(day) {
    const version = ++detailVersion;
    if (list.dataset.day !== day) {
      list.dataset.day = day;
      list.scrollTop = 0;
      list.parentElement.scrollTop = 0;
    }
    selected = day;
    list.inert = true;
    byId('calendar-date').textContent = fullFormat.format(date(day));
    for (const cell of days.children) cell.setAttribute('aria-pressed', cell.dataset.day === day);
    try {
      const result = await calendarHistory.details(day, live);
      if (version === detailVersion && visible()) showDetails(result);
    } catch (error) {
      if (version !== detailVersion || !visible()) return;
      const current = day === live.day ? live.items : new Map();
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
    byId('calendar-month').textContent = monthFormat.format(first);
    const fragment = document.createDocumentFragment();
    for (let number=1; number<=size; number++) {
      const day = prefix+'-'+String(number).padStart(2,'0');
      const button = document.createElement('button');
      button.dataset.day = day;
      button.setAttribute('aria-label', fullFormat.format(date(day)));
      if (number === 1) button.style.gridColumnStart = first.getDay()+1;
      if (day === today) button.setAttribute('aria-current', 'date');
      if (day > today) button.className = 'future';
      const circle = document.createElement('span');
      circle.textContent = number;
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
      rows = new Map([[live.day,totals(live.items)]]);
    }
    if (version !== monthVersion || !visible()) return;
    for (const button of days.children) {
      const row = rows.get(button.dataset.day);
      if (!row?.total) continue;
      button.classList.add('recorded');
      button.style.setProperty('--intensity', .09 + .83*row.rate);
      button.setAttribute('aria-label', button.getAttribute('aria-label') + ', ' + percent(row.rate));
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
  return {clock, refresh, show() { selected = today; return refresh(); }};
}
