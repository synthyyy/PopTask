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
      // Legacy fallback for completions saved without a timestamp.
      day: reportDay,
    };
  }

  // Only the live Completed list contributes completions before an automatic reset.
  function entries(records) {
    const result = new Map();
    for (const task of records) {
      if (task.status === 'done') {
        result.set(task.id, {id:task.id, name:task.name, memo:task.memo || undefined,
          dueDate:task.dueDate, remindDays:task.remindDays, reminded:task.reminded, remindedDay:task.remindedDay, completedDay:task.completedDay, completedAt:task.completedAt ?? null});
      } else if (task.status === 'active') {
        result.set(task.id, null);
      }
    }
    return result;
  }

  // A single reset interval can straddle two civil dates (and two months).
  function byDay(records, fallback) {
    const today = key(new Date());
    const days = new Map([[today,new Map()]]);
    for (const [id,item] of entries(records)) {
      const day = !item ? today : item.completedDay ||
        (item.completedAt == null ? fallback : key(new Date(item.completedAt)));
      if (!days.has(day)) days.set(day,new Map());
      days.get(day).set(id,item);
    }
    return days;
  }

  function totals(items) {
    let count = 0;
    for (const value of items.values()) if (value) count++;
    return {count, total:items.size};
  }

  // Month reads never fetch completed names. Membership is needed only for
  // live dates when a previous reset has already credited that same date.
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

  async function updateDays(days, update) {
    if (!days.length) return;
    const db = await open();
    // One reset can cover multiple dates. Save all of them or none of them.
    return new Promise((resolve,reject) => {
      const tx = db.transaction(['members','completed','totals'], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error('Calendar write aborted'));
      const members = tx.objectStore('members');
      const names = tx.objectStore('completed');
      for (const day of days) {
        const old = members.get(day);
        const tasks = names.get(day);
        tasks.onsuccess = () => {
          const cycles = old.result?.cycles ?? [];
          const merged = update(old.result, tasks.result, cycles, day);
          if (!merged) return;
          const ids = Array.from(merged, ([id, item]) => [id, Boolean(item)]);
          members.put({ids,cycles}, day);
          names.put([...merged.values()].filter(Boolean), day);
          tx.objectStore('totals').put({day, ...totals(merged)}, day);
        };
      }
    });
  }

  function commit(cycle, days) {
    const completedDays = [...days.keys()].filter(day => totals(days.get(day)).count);
    return updateDays(completedDays, (members, names, cycles, day) => {
      if (cycles.some(entry => entry.id === cycle.id)) return;
      cycles.push({...cycle,day});
      return combine(members, names, days.get(day));
    });
  }

  function editCompleted(day, id, name) {
    return updateDays([day], (members, names) => {
      const items = combine(members, names);
      const task = items.get(id);
      if (!task) return;
      if (name === null) items.delete(id);
      else task.name = name;
      return items;
    });
  }

  function restoreEntry(day, task) {
    return updateDays([day], (members, names) => {
      const items = combine(members, names);
      items.set(task.id, task);
      return items;
    });
  }

  async function month(prefix, live) {
    const db = await open();
    const tx = db.transaction(['totals','members']);
    const range = IDBKeyRange.bound(prefix+'-01', prefix+'-31');
    const current = [...live.keys()].filter(day => day.startsWith(prefix+'-'));
    const [rows, members] = await Promise.all([
      read(tx.objectStore('totals').getAll(range)),
      Promise.all(current.map(day => read(tx.objectStore('members').get(day)))),
    ]);
    const result = new Map(rows.map(row => [row.day, row]));
    current.forEach((day,i) => result.set(day, totals(combine(members[i], null, live.get(day)))));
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
    const items = combine(members, names, live.get(day));
    return {...totals(items), completed:[...items.values()].filter(Boolean)};
  }
  return { key, date, shift, cycle, entries, byDay, totals, commit, editCompleted, restoreEntry, month, details };
})();
