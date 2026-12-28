// Stands in for the local Sofi server when the page is online: shows the sign-in, then answers what the page asks for.
import { open } from './store.js';
import { Problem, changeBudget, changeOwed, changeSpent, changeTask, fileTask, isOver, newMonth, turn, removeTask } from './logic.js';

const gate = document.getElementById('door'), button = gate.querySelector('button'), word = gate.querySelector('p');
const parts = {}, PARTS = ['tasks', 'budget', 'world'];
const EMPTY = { tasks: {}, budget: { limit: '0', items: [], bin: [], past: [], spent: [], owed: [] }, world: { places: [], releases: { clients: {} }, ticket: '' } };
const value = part => structuredClone(parts[part]?.value ?? EMPTY[part]);
const newer = (part, got) => { if (!parts[part] || got.rev >= parts[part].rev) parts[part] = got; };
let store;

const change = async (part, work) => {
  let out;
  try {
    newer(part, await store.update(part, now => { const all = now ?? structuredClone(EMPTY[part]); if (part === 'budget') turn(all); out = work(all); return all; }));
  } catch (e) {
    if (e instanceof Problem) throw e;
    console.error(e.code || e.name);
    throw new Error('That could not be saved. Check your connection and try again.');
  }
  return structuredClone(out);
};

// Only a local Sofi writes the world part, so without it there is none: the account is used online alone.
const solo = () => !parts.world?.rev;
// Of the earlier months the page gets only the totals.
const shown = ({ past, ...budget }) => ({ ...budget, months: past.map(p => ({ id: p.id, ended: p.ended, limit: p.limit, spent: Math.round(p.spent.reduce((n, e) => n + e.amount, 0) * 100) / 100 })) });

async function answer(path, method, body = {}) {
  if (path === 'state') return { ...value('world'), tasks: value('tasks'), roots: [], work: '', azure: '', online: '', solo: solo() };
  if (path === 'budget' && method === 'GET') return shown(isOver(value('budget')) ? await change('budget', all => all).catch(() => value('budget')) : value('budget'));
  if (path === 'month') return shown(await change('budget', all => newMonth(all)));
  const spent = /^spent\/([\w-]{1,64})$/.exec(path);
  if (spent) return shown(await change('budget', all => changeSpent(all, spent[1], body, method === 'DELETE')));
  const owed = /^owed\/([\w-]{1,64})$/.exec(path);
  if (owed) return shown(await change('budget', all => changeOwed(all, owed[1], body, method === 'DELETE')));
  const budget = /^budget(?:\/([\w-]{1,64}))?$/.exec(path), task = /^tasks\/([\w-]{1,64})(\/file)?$/.exec(path);
  if (budget) return shown(await change('budget', all => changeBudget(all, budget[1], body, method === 'DELETE')));
  if (task && method === 'DELETE') return change('tasks', all => removeTask(all, task[1]));
  if (task) return change('tasks', all => task[2] ? fileTask(all, task[1], body, value('world').places, solo()) : changeTask(all, task[1], body));
  throw new Error('Folders open only on your computer.');
}

function shut(text, label) {
  document.documentElement.classList.remove('in');
  word.textContent = text;
  button.textContent = label;
  button.hidden = !label;
}

try {
  if (top !== self) throw 0; // never inside another website's page
  store = await open();
  let user = null;
  store.onUser(async now => {
    if (user && !now) return location.reload(); // nothing of a signed-out session stays on the page
    if (user) return;
    user = now;
    if (!user) return shut('', 'Sign in with Google');
    shut('Opening…', '');
    try {
      await Promise.all(PARTS.map(part => new Promise((ok, fail) => store.watch(part, got => { newer(part, got); ok(); }, fail))));
    } catch (e) {
      if (e.code !== 'permission-denied') return shut('Sofi could not be reached. Check your connection and reload.', '');
      return shut('This account has no access to Sofi.', 'Use another account');
    }
    document.documentElement.classList.add('in');
    window.sofiReady(answer);
  });
  button.onclick = async () => {
    if (user) return store.signOut();
    try { await store.signIn(); }
    catch (e) { if (!/popup-closed|cancelled-popup/.test(e.code)) word.textContent = e.code === 'auth/popup-blocked' ? 'Allow the sign-in window to open, then try again.' : 'Sign-in did not work. Please try again.'; }
  };
  document.getElementById('leave').onclick = () => store.signOut();
} catch (e) {
  shut('Sofi could not be reached. Check your connection and reload.', '');
}
