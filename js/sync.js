// SYNC: makes this device and the cloud agree, without losing anything.
//
// For every item we remember what it looked like last time both sides agreed.
// If only one side has changed since then, that side wins. If both changed, we keep both.
import { readEntry, readLists, readSession } from './backup.js';

const READERS = { entry: readEntry, session: readSession, lists: readLists };
const BATCH = 100;
const BIGGEST = 1000000; // characters sent in one go

// Every item becomes text, because text is easy to compare.
function readDevice(load) {
  const items = new Map();
  for (const e of load('entries', [])) items.set(`entry:${e.id}`, JSON.stringify(e));
  for (const s of load('sessions', [])) items.set(`session:${s.id}`, JSON.stringify(s));
  const lists = load('lists', null);
  if (lists) items.set('lists:main', JSON.stringify(lists));
  return items;
}

function writeDevice(items, store) {
  const all = (kind) => [...items].filter(([key]) => key.startsWith(kind + ':')).map(([, text]) => JSON.parse(text));
  store('entries', all('entry'));
  store('sessions', all('session'));
  if (items.has('lists:main')) store('lists', JSON.parse(items.get('lists:main')));
}

const split = (key) => { const at = key.indexOf(':'); return { kind: key.slice(0, at), id: key.slice(at + 1) }; };
const FORMAT = 2; // 2 = encrypted. Older sync records are ignored, so everything is sent again, locked.
const freshState = (userId) => ({ format: FORMAT, userId, cursor: 0, items: {} });

function joinLists(a, b) {
  const [x, y] = [JSON.parse(a), JSON.parse(b)];
  const both = (name) => [...new Set([...x[name], ...y[name]])];
  return JSON.stringify({ emotions: both('emotions'), symptoms: both('symptoms') });
}

// Returns the text of an unlocked item, or null if it was deleted. Rejects anything malformed.
function readCloud(row) {
  if (row.text === null) return null;
  const value = READERS[row.kind](JSON.parse(row.text));
  if (row.kind !== 'lists' && value.id !== row.id) throw new Error('Damaged item');
  return JSON.stringify(value);
}

function takeIn(rows, device, state) {
  let changed = false;
  const put = (key, text) => { changed = true; if (text === null) device.delete(key); else device.set(key, text); };
  for (const row of rows) {
    state.cursor = Math.max(state.cursor, row.version);
    const key = `${row.kind}:${row.id}`;
    const agreed = state.items[key];
    if (agreed && agreed.version >= row.version) continue; // our own change coming back
    const theirs = readCloud(row);
    const mine = device.get(key) ?? null;
    const before = agreed?.text ?? null;

    if (mine === theirs) { /* already the same */ }
    else if (mine === before || mine === null) put(key, theirs); // only they changed it, or their edit beats our delete
    else if (theirs === null) { /* our edit beats their delete */ }
    else if (row.kind === 'lists') put(key, joinLists(theirs, mine));
    else if (row.kind === 'entry') {
      const copy = { ...JSON.parse(mine), id: crypto.randomUUID() };
      put(key, theirs);
      put(`entry:${copy.id}`, JSON.stringify(copy)); // both changed: keep both versions
    } else put(key, theirs);
    state.items[key] = { version: row.version, text: theirs };
  }
  return changed;
}

function findChanges(device, state) {
  const changes = [];
  for (const key of new Set([...device.keys(), ...Object.keys(state.items)])) {
    const mine = device.get(key) ?? null;
    const agreed = state.items[key];
    if (mine !== (agreed?.text ?? null)) changes.push({ ...split(key), text: mine, base: agreed?.version ?? 0 });
  }
  return changes;
}

function* inBatches(changes) {
  let batch = [];
  let size = 0;
  for (const change of changes) {
    const length = change.text?.length ?? 0;
    if (batch.length === BATCH || (batch.length && size + length > BIGGEST)) { yield batch; batch = []; size = 0; }
    batch.push(change);
    size += length;
  }
  if (batch.length) yield batch;
}

// Returns true if anything on this device changed.
export async function sync({ userId, load, store, pull, push, cipher }) {
  let deviceChanged = false;
  for (let attempt = 0; attempt < 5; attempt++) {
    let state = load('sync', null);
    if (state && state.userId !== userId) throw new Error('This journal belongs to another account');
    // Entries missing altogether means the browser lost them, not that you deleted them.
    // Start again from the cloud instead of telling the cloud to delete everything.
    if (!state || state.format !== FORMAT || (load('entries', null) === null && Object.keys(state.items).length)) state = freshState(userId);

    const rows = await Promise.all((await pull(state.cursor)).map(cipher.open));
    // Nothing below waits until the device is saved, so you can't edit halfway through.
    const device = readDevice(load);
    if (takeIn(rows, device, state)) { writeDevice(device, store); deviceChanged = true; }
    store('sync', state);

    const changes = findChanges(device, state);
    let refused = false;
    for (const batch of inBatches(changes)) {
      const locked = await Promise.all(batch.map(async (change) => ({ ...await cipher.seal(change), base: change.base })));
      const saved = new Map((await push(locked)).map((s) => [`${s.kind}:${s.id}`, s.version]));
      batch.forEach((change, i) => {
        const version = saved.get(`${locked[i].kind}:${locked[i].id}`);
        if (version) state.items[`${change.kind}:${change.id}`] = { version, text: change.text };
        else refused = true; // another device got in first, so go round again
      });
      store('sync', state);
    }
    if (!refused) return deviceChanged;
  }
  throw new Error('Sync kept being interrupted');
}
