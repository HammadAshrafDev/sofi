// The changes the page can ask for, done here when there is no local Sofi to do them. They follow change_task, file_task
// and the Budget part of sofi.py; tests/same.py checks that both give the same result. Each one changes the data it is given.
class Problem extends Error {}
const no = text => { throw new Problem(text); };
const TICKET = /(?<![\p{L}\p{N}_/&])(?:ticket ?)?#(\d{4,})(?![\p{L}\p{N}_])/giu;
const unlocked = thing => { if (thing?.locked) no(`"${thing.title}" is locked, so nothing was changed. Unlock it on the Sofi page first.`); };
const unique = items => [...new Set(items)];

function pullTickets(task) {
  const found = [...task.title.matchAll(TICKET)].map(m => m[1]);
  if (!found.length) return;
  const title = task.title.replace(TICKET, ' ').replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/\s+/g, ' ').replace(/\s+(?=[,.:;)])/g, '')
    .replace(/^[ \-–—:,;|]+|[ \-–—:,;|]+$/g, '');
  task.title = title || 'Untitled ticket';
  task.tickets = unique([...(task.tickets || []), ...found]);
}

export function changeTask(tasks, id, body) {
  const { around, ...patch } = body, task = { ...tasks[id] };
  if (patch.locked !== false && !around && !Object.keys(patch).every(k => k === 'peek')) unlocked(task);
  for (const [k, v] of Object.entries(patch)) if (!['places', 'folders', 'made', 'waiting', 'refile'].includes(k)) task[k] = v;
  if (patch.tickets) {
    const found = patch.tickets.map(n => /^\s*#?(\d{4,12})\s*$/.exec(n));
    if (!found.every(Boolean)) no('Ticket numbers have at least four digits.');
    task.tickets = unique(found.map(m => m[1]));
  }
  if (typeof task.title !== 'string') no('A ticket needs a title.');
  return tasks[id] = task;
}

export function removeTask(tasks, id) {
  unlocked(tasks[id]);
  delete tasks[id];
  return {};
}

// Folders are made by the local Sofi: refile asks it to, the next time it syncs.
export function fileTask(tasks, id, body, places, solo = false) {
  const task = tasks[id];
  if (!task) no('That ticket is no longer there.');
  if (Object.keys(body).length) unlocked(task);
  if (['work', 'personal'].includes(body.tab) && body.tab !== (task.tab || 'work')) {
    task.tab = body.tab;
    delete task.places;
    task.folders = [];
  }
  if (solo) return task; // no tickets or folders, so a # in a title is only text
  if (body.places) {
    const known = new Set([...places.map(p => p.path), ...(task.places || [])]);
    if (!body.places.every(p => known.has(p))) no('That folder is not one Sofi looks after.');
    task.places = unique(body.places);
    task.folders = [...task.places];
  }
  pullTickets(task);
  task.refile = true;
  return task;
}

const cents = n => Math.round(n * 100) / 100;
const number = n => typeof n === 'number' && n >= 0 && n < 1e12;
const logged = (budget, id) => cents(budget.spent.reduce((n, e) => e.item === id ? n + e.amount : n, 0));
const monthOf = ms => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const automatic = (e, id) => e.auto && e.item === id;

function settle(budget, item, now) {
  if (!item?.due) return;
  const done = logged(budget, item.id), month = thisMonth(budget, now);
  if (done && done >= item.amount) {
    if (!item.paid) {
      item.paid = now;
      if (item.due !== month) { item.was = item.due; item.due = month; }
    }
  } else if (item.paid) {
    delete item.paid;
    if (item.was) item.due = item.was;
    delete item.was;
  }
}

function tick(budget, item, on, now) {
  if (on) {
    const done = logged(budget, item.id), rest = item.due || !done ? item.amount - done : 0;
    if (!done && (!item.amount || item.high && !item.due)) no('Record how much it was first.');
    if (rest > 0) budget.spent.unshift({ id: crypto.randomUUID(), title: item.title, amount: cents(rest), on: now, item: item.id, auto: true });
    if (!item.due) item.finished = true;
  } else {
    budget.spent = budget.spent.filter(e => !automatic(e, item.id));
    delete item.finished;
  }
  settle(budget, item, now);
  if (!on && item.paid) no('Remove its payments under Spent first.');
}

function setActual(budget, item, amount, now) {
  const others = cents(budget.spent.reduce((n, e) => e.item === item.id && !e.auto ? n + e.amount : n, 0));
  if (!item.finished || !number(amount) || !amount) no('Type how much it was.');
  if (amount < others) no(`Its payments already add up to ${others.toLocaleString('en-US')}. Remove one of those first.`);
  const kept = budget.spent.find(e => automatic(e, item.id));
  budget.spent = budget.spent.filter(e => !automatic(e, item.id));
  if (amount > others) budget.spent.unshift({ id: crypto.randomUUID(), title: item.title, on: now, item: item.id, auto: true, ...kept, amount: cents(amount - others) });
}

// Counts a payment towards another expense, or with null towards nothing planned.
function moveSpent(budget, entry, to, now) {
  const was = budget.items.find(i => i.id === entry.item), next = budget.items.find(i => i.id === to), { auto } = entry;
  if (was === next && (was || !('item' in entry))) return;
  delete entry.auto; delete entry.item;
  if (next) entry.item = next.id;
  settle(budget, was, now);
  if (was && (auto || !logged(budget, was.id))) delete was.finished;
}

export function changeSpent(budget, id, body, remove = false, now = Date.now()) {
  let entry = budget.spent.find(e => e.id === id);
  if (remove) {
    if (entry) budget.spent.splice(budget.spent.indexOf(entry), 1);
  } else {
    const amount = 'amount' in body ? body.amount : entry?.amount, title = body.title || entry?.title;
    if (!number(amount) || !amount) no('Type how much was spent.');
    if (typeof title !== 'string' || !title.trim()) no('Type what it was spent on.');
    if (entry) {
      entry.amount = cents(amount);
      if ('item' in body) moveSpent(budget, entry, body.item, now);
    }
    else {
      entry = { id, title: title.trim().slice(0, 200), amount: cents(amount), on: now };
      if (budget.items.some(i => i.id === body.item)) entry.item = body.item;
      budget.spent.unshift(entry);
    }
  }
  const item = entry && budget.items.find(i => i.id === entry.item);
  settle(budget, item, now);
  if (body.done && item && !item.due) item.finished = entry.auto = true;
  if (remove && item && (entry.auto || !logged(budget, item.id))) delete item.finished;
  return budget;
}

// Money others owe. old: it left before this budget began. back: it was paid back.
export function changeOwed(budget, id, body, remove = false, now = Date.now()) {
  const owed = budget.owed ??= [], at = owed.findIndex(e => e.id === id);
  if (remove) {
    if (at >= 0) owed.splice(at, 1);
    return budget;
  }
  const next = { id, on: now, ...owed[at] };
  for (const k of ['title', 'amount']) if (k in body) next[k] = body[k];
  if (typeof next.title !== 'string' || !next.title.trim()) no('Type who owes it.');
  if (!number(next.amount) || !next.amount) no('Type how much is owed.');
  next.title = next.title.trim().slice(0, 200); next.amount = cents(next.amount);
  for (const k of ['old', 'back']) if (k in body) { if (body[k]) next[k] = true; else delete next[k]; }
  if (at >= 0) owed[at] = next; else owed.push(next);
  return budget;
}

const later = (month, by) => { const [y, m] = month.split('-').map(Number), n = y * 12 + m - 1 + by; return Math.floor(n / 12) + '-' + String(n % 12 + 1).padStart(2, '0'); };
// From the 25th on it is already the next month's budget; one that starts early in a month has that month's name.
const monthNow = (start, now) => { const day = new Date(now).getDate(); return later(monthOf(now), start >= 16 ? +(day >= start) : -(day < start)); };
const thisMonth = (budget, now) => budget.start ? budget.month : monthOf(now);
// 1500, 1,500, 75k or 75000+4500, as the page reads it.
function worth(text) {
  const t = text.replace(/[\s,]/g, '');
  if (!/^\d*\.?\d+k?([+-]\d*\.?\d+k?)*$/i.test(t)) return 0;
  return cents(t.match(/[+-]?[\d.]+k?/gi).reduce((all, x) => all + parseFloat(x) * (/k$/i.test(x) ? 1000 : 1), 0));
}

export function newMonth(budget, now = Date.now()) {
  const { start } = budget, owed = budget.owed || [], gone = { limit: budget.limit, spent: budget.spent, items: budget.items.map(i => ({ ...i })) };
  if (start) {
    gone.id = budget.month;
    while (budget.past.some(p => p.id === gone.id)) gone.id += '+';
    const away = owed.reduce((n, e) => n + (e.old ? e.back ? -e.amount : 0 : e.back ? 0 : e.amount), 0);
    const left = cents(worth(budget.limit) - budget.spent.reduce((n, e) => n + e.amount, 0) - away);
    budget.limit = left >= .01 ? left.toFixed(2).replace(/\.?0+$/, '') : '0';
    budget.month = later(budget.month, 1);
  } else { gone.id = crypto.randomUUID(); gone.ended = now; }
  const month = thisMonth(budget, now), items = [];
  for (const i of budget.items) {
    const done = logged(budget, i.id);
    if (i.paid || i.once && !i.due && (i.finished || done)) continue;
    delete i.finished;
    if (i.from <= month) delete i.from;
    if (i.due && done) {
      i.amount = cents(i.amount - done);
      if (i.high) i.high = cents(i.high - done);
    }
    items.push(i);
  }
  budget.past.push(gone);
  budget.items = items; budget.spent = [];
  budget.owed = owed.filter(e => !e.back).map(e => ({ ...e, old: true }));
  return budget;
}

export const isOver = (budget, now = Date.now()) => !!budget.start && budget.month < monthNow(budget.start, now);
// Starts the months that have begun since. Worked out from the budget alone, so that the computer comes to the same.
export function turn(budget, now = Date.now()) {
  while (isOver(budget, now)) newMonth(budget, now);
  return budget;
}

// Moves an expense, or what is left of it, to next month.
function roll(budget, item, now) {
  const done = logged(budget, item.id), to = later(thisMonth(budget, now), 1);
  if (item.due) {
    if (item.paid) no('That is already paid.');
    item.due = to;
  } else if (!done && !item.finished) item.from = to;
  else {
    const low = cents(Math.max(item.amount - done, 0)), high = cents(Math.max((item.high ?? item.amount) - done, 0));
    if (item.finished || !high) no('Nothing is left of it to move.');
    budget.items.splice(budget.items.indexOf(item) + 1, 0, { id: crypto.randomUUID(), title: item.title, amount: low, ...high > low && { high }, once: true, from: to });
    item.finished = true;
  }
}

export function changeBudget(budget, id, body, remove = false, now = Date.now()) {
  if (!id && 'start' in body) {
    const { start } = body;
    if (!Number.isInteger(start) || start < 0 || start > 28) no('A month starts on a day from 1 to 28.');
    if (start) { const next = monthNow(start, now); budget.start = start; budget.month = budget.month > next ? budget.month : next; }
    else { delete budget.start; delete budget.month; }
    return budget;
  }
  if (!id) {
    if (typeof body.limit !== 'string' || !/^[\d.,kK+\- ]{1,100}$/.test(body.limit)) no('The budget must be a number.');
    budget.limit = body.limit;
    return budget;
  }
  const { items, bin } = budget, at = items.findIndex(i => i.id === id), item = items[at];
  if (item && 'tick' in body) { tick(budget, item, body.tick, now); return budget; }
  if (item && 'actual' in body) { setActual(budget, item, body.actual, now); return budget; }
  if (body.locked !== false) unlocked(item);
  if (item && 'roll' in body && !remove) {
    if (body.roll) roll(budget, item, now); else delete item.from;
    return budget;
  }
  if (remove) {
    if (item) { items.splice(at, 1); budget.bin = [item, ...bin].slice(0, 100); }
    return budget;
  }
  if (body.restore) {
    const from = bin.findIndex(i => i.id === id);
    if (from >= 0) items.push(...bin.splice(from, 1));
    return budget;
  }
  const next = { id, amount: 0, ...item };
  for (const k of ['title', 'amount']) if (k in body) next[k] = body[k];
  if (typeof next.title !== 'string' || !next.title.trim()) no('An expense needs a name.');
  if (!number(next.amount)) no('The amount must be a number.');
  if ('amount' in body) {
    delete next.high; delete next.guess;
    if (body.high != null) {
      if (!number(body.high) || body.high < next.amount) no('A range goes from the lower amount to the higher one.');
      if (body.high > next.amount) next.high = body.high;
    }
    if (body.guess) next.guess = true;
  }
  if ('locked' in body) {
    delete next.locked; delete next.aside;
    if (body.locked) { next.locked = true; if (body.aside) next.aside = true; }
  }
  if ('once' in body) { delete next.once; if (body.once) next.once = true; }
  if ('optional' in body) {
    delete next.optional;
    if (body.optional) {
      if (next.due) no('A debt cannot be optional. Move it to a later month instead.');
      next.optional = true;
    }
  }
  if ('due' in body) {
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(body.due)) no('A debt needs a month.');
    next.due = body.due;
  }
  if (item) items[at] = next; else items.push(next);
  settle(budget, next, now);
  if ('before' in body && body.before !== id) {
    items.splice(items.indexOf(next), 1);
    const to = items.findIndex(i => i.id === body.before);
    items.splice(to < 0 ? items.length : to, 0, next);
  }
  return budget;
}
export { Problem };
