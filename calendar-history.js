'use strict';

// Local civil dates avoid UTC shifts and 23/25-hour daylight saving days.
const calendarHistory = (() => {
  function key(date) {
    return [String(date.getFullYear()).padStart(4,'0'), String(date.getMonth()+1).padStart(2,'0'),
      String(date.getDate()).padStart(2,'0')].join('-');
  }

  function date(day) {
    return new Date(day + 'T12:00:00');
  }

  function shift(day, delta) {
    const d = date(day);
    d.setDate(d.getDate() + delta);
    return key(d);
  }

  function cycle(lastDate, minute, revision, reportDay = lastDate) {
    const scheduled = shift(lastDate, 1);
    return {
      id: scheduled + '/' + minute + '/' + revision,
      scheduled, minute,
      // Both live and archived totals belong to the local day the interval began.
      day: reportDay,
    };
  }

  // Only the live Completed list contributes completions before an automatic reset.
  function entries(records) {
    const result = new Map();
    for (const task of records) {
      if (task.status === 'done') {
        result.set(task.id, {id:task.id, name:task.name, memo:task.memo || undefined,
          dueDate:task.dueDate, remindDays:task.remindDays, reminded:task.reminded, completedAt:task.completedAt ?? null});
      } else if (task.status === 'active') {
        result.set(task.id, null);
      }
    }
    return result;
  }

  function totals(items) {
    let count = 0;
    for (const value of items.values()) if (value) count++;
    return {count, total:items.size, rate:items.size ? count/items.size : null};
  }

  // Month reads never fetch completed names. Membership is needed only for
  // the live day when a previous reset has already credited that same date.
  let connection;
  function open() {
    if (!connection) connection = new Promise((resolve, reject) => {
      const request = indexedDB.open('poptask.calendar', 1);
      request.onupgradeneeded = () => {
        for (const name of ['totals','members','completed']) request.result.createObjectStore(name);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Calendar database is blocked'));
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); connection = null; };
        db.onclose = () => { connection = null; };
        resolve(db);
      };
    }).catch(error => { connection = null; throw error; });
    return connection;
  }

  function read(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function combine(members, completed, live) {
    const result = new Map((members?.ids ?? []).map(([id, done]) => [id, done]));
    for (const item of completed ?? []) result.set(item.id, item);
    for (const [id, value] of live ?? []) {
      if (!result.has(id) || (!result.get(id) && value)) result.set(id, value);
    }
    return result;
  }

  async function updateDay(day, update) {
    const db = await open();
    // The cycle receipt, merged IDs, completed names and totals commit together.
    // A retry after an interrupted localStorage update reuses the same receipt.
    return new Promise((resolve,reject) => {
      const tx = db.transaction(['members','completed','totals'], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error('Calendar write aborted'));
      const members = tx.objectStore('members');
      const names = tx.objectStore('completed');
      const old = members.get(day);
      const tasks = names.get(day);
      tasks.onsuccess = () => {
        const cycles = old.result?.cycles ?? [];
        const merged = update(old.result, tasks.result, cycles);
        if (!merged) return;
        const ids = Array.from(merged, ([id, item]) => [id, Boolean(item)]);
        members.put({ids,cycles}, day);
        names.put([...merged.values()].filter(Boolean), day);
        tx.objectStore('totals').put({day, ...totals(merged)}, day);
      };
    });
  }

  async function commit(cycle, items) {
    if (!items.size) return;
    return updateDay(cycle.day, (members, names, cycles) => {
      if (cycles.some(entry => entry.id === cycle.id)) return;
      cycles.push(cycle);
      return combine(members, names, items);
    });
  }

  function editCompleted(day, id, name) {
    return updateDay(day, (members, names) => {
      const items = combine(members, names);
      const task = items.get(id);
      if (!task) return;
      if (name === null) items.delete(id);
      else task.name = name;
      return items;
    });
  }

  function restoreEntry(day, task) {
    return updateDay(day, (members, names) => {
      const items = combine(members, names);
      items.set(task.id, task);
      return items;
    });
  }

  async function month(prefix, live) {
    const db = await open();
    const tx = db.transaction(['totals','members']);
    const range = IDBKeyRange.bound(prefix+'-01', prefix+'-31');
    const current = live.day.startsWith(prefix+'-');
    const [rows, members] = await Promise.all([
      read(tx.objectStore('totals').getAll(range)),
      current ? read(tx.objectStore('members').get(live.day)) : undefined,
    ]);
    const result = new Map(rows.map(row => [row.day, row]));
    if (current) result.set(live.day, totals(combine(members, null, live.items)));
    return result;
  }

  async function details(day, live) {
    const db = await open();
    const tx = db.transaction(['members','completed']);
    const [members, names] = await Promise.all([
      read(tx.objectStore('members').get(day)),
      read(tx.objectStore('completed').get(day)),
    ]);
    for (const task of names ?? []) task.archived = true;
    const items = combine(members, names, day === live.day ? live.items : null);
    return {...totals(items), completed:[...items.values()].filter(Boolean)};
  }
  return { key, date, shift, cycle, entries, totals, commit, editCompleted, restoreEntry, month, details };
})();
