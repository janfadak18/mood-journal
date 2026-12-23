// Pretend devices sharing a pretend cloud. Run with: node --test tests/sync.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { sync } from '../js/sync.js';
import { makeCipher, makeRecoveryKey, tidyRecoveryKey } from '../js/secret.js';

const KEY = await makeRecoveryKey();
const cipher = await makeCipher(KEY, 'me');

const entry = (id, notes = '', date = '2026-12-01') => ({ id, date, time: '09:00', mood: 5, emotions: [], symptoms: {}, sleep: '', notes });

function cloud() { // follows the same rules as save_items in supabase/setup.sql
  const rows = new Map(); let version = 0;
  return {
    rows,
    pull: async (after) => [...rows.values()].filter((r) => r.version > after).sort((a, b) => a.version - b.version).map((r) => ({ ...r })),
    push: async (changes) => changes.flatMap((c) => {
      const key = `${c.kind}:${c.id}`; const old = rows.get(key);
      if (c.base === 0 ? old : old?.version !== c.base) return [];
      rows.set(key, { kind: c.kind, id: c.id, payload: c.payload, version: ++version });
      return [{ kind: c.kind, id: c.id, version }];
    }),
  };
}
function device(c, userId = 'me') {
  const saved = {};
  const d = {
    saved, before: null,
    load: (n, fallback) => n in saved ? JSON.parse(saved[n]) : fallback,
    store: (n, v) => { saved[n] = JSON.stringify(v); },
    get entries() { return d.load('entries', []); },
    set entries(v) { d.store('entries', v); },
    notes: () => d.entries.map((e) => e.notes).sort(),
    sync: () => sync({ userId, cipher, load: d.load, store: d.store, pull: async (a) => { const r = await c.pull(a); d.during?.(); return r; }, push: async (x) => { await d.beforePush?.(); return c.push(x); } }),
  };
  return d;
}
async function pair() { const c = cloud(); const a = device(c), b = device(c); a.entries = [entry('1', 'one'), entry('2', 'two')]; await a.sync(); await b.sync(); return { c, a, b }; }

test('entries reach the other device, and nothing is sent twice', async () => {
  const { c, a, b } = await pair();
  assert.deepEqual(b.notes(), ['one', 'two']);
  const v = Math.max(...[...c.rows.values()].map((r) => r.version));
  assert.equal(await a.sync(), false); assert.equal(await b.sync(), false);
  assert.equal(Math.max(...[...c.rows.values()].map((r) => r.version)), v);
});
test('edits and deletions travel', async () => {
  const { a, b } = await pair();
  b.entries = [entry('1', 'edited')]; await b.sync(); await a.sync();
  assert.deepEqual(a.notes(), ['edited']);
});
test('both devices edit the same entry: both versions are kept everywhere', async () => {
  const { a, b } = await pair();
  a.entries = [entry('1', 'from a'), entry('2', 'two')]; b.entries = [entry('1', 'from b'), entry('2', 'two')];
  await a.sync(); await b.sync(); await a.sync();
  assert.deepEqual(a.notes(), ['from a', 'from b', 'two']); assert.deepEqual(b.notes(), a.notes());
});
test('an edit beats a deletion, in both directions', async () => {
  for (const editFirst of [true, false]) {
    const { a, b } = await pair();
    a.entries = [entry('1', 'edited'), entry('2', 'two')]; b.entries = [entry('2', 'two')];
    for (const d of editFirst ? [a, b, a] : [b, a, b]) await d.sync();
    assert.deepEqual(a.notes(), ['edited', 'two']); assert.deepEqual(b.notes(), ['edited', 'two']);
  }
});
test('first login joins two separate journals and their lists', async () => {
  const c = cloud(), a = device(c), b = device(c);
  a.entries = [entry('a', 'a')]; b.entries = [entry('b', 'b')];
  a.store('lists', { emotions: ['Calm'], symptoms: ['A'] }); b.store('lists', { emotions: ['Sad'], symptoms: ['A'] });
  await a.sync(); await b.sync(); await a.sync();
  assert.deepEqual(a.notes(), ['a', 'b']); assert.deepEqual(b.notes(), ['a', 'b']);
  assert.deepEqual(a.load('lists').emotions, ['Calm', 'Sad']); assert.deepEqual(a.load('lists'), b.load('lists'));
});
test('a device that lost its data gets it back and does not wipe the cloud', async () => {
  const { a, b } = await pair();
  delete b.saved.entries; await b.sync(); await a.sync();
  assert.deepEqual(b.notes(), ['one', 'two']); assert.deepEqual(a.notes(), ['one', 'two']);
});
test('an entry written while syncing is not lost', async () => {
  const { a, b } = await pair();
  a.during = () => { a.during = null; a.entries = [...a.entries, entry('3', 'mid pull')]; };
  await a.sync();
  a.entries = [...a.entries, entry('4', 'x')];
  a.beforePush = () => { a.beforePush = null; a.entries = [...a.entries, entry('5', 'mid push')]; };
  await a.sync(); await a.sync(); await b.sync();
  assert.deepEqual(b.notes(), ['mid pull', 'mid push', 'one', 'two', 'x']);
});
test('another device saving halfway through is noticed', async () => {
  const { a, b } = await pair();
  a.entries = [entry('1', 'from a'), entry('2', 'two')]; b.entries = [entry('1', 'from b'), entry('2', 'two')];
  a.beforePush = async () => { a.beforePush = null; await b.sync(); };
  await a.sync(); await b.sync();
  assert.deepEqual(a.notes(), ['from a', 'from b', 'two']); assert.deepEqual(b.notes(), a.notes());
});
test('losing connection after the cloud saved does not duplicate', async () => {
  const c = cloud(), a = device(c), b = device(c); a.entries = [entry('1', 'one')];
  const push = c.push; c.push = async (x) => { await push(x); c.push = push; throw new TypeError('offline'); };
  await assert.rejects(a.sync()); await a.sync(); await b.sync();
  assert.deepEqual(a.notes(), ['one']); assert.deepEqual(b.notes(), ['one']);
});
test('damaged cloud data is refused and the device is untouched', async () => {
  const { c, a } = await pair();
  c.rows.set('bad', { ...await cipher.seal({ kind: 'entry', id: '9', text: '{"id":"9","mood":99}' }), version: 99 });
  const before = a.saved.entries; await assert.rejects(a.sync()); assert.equal(a.saved.entries, before);
});
test("someone else's account is refused", async () => {
  const { c, a } = await pair();
  await assert.rejects(sync({ userId: 'other', cipher, load: a.load, store: a.store, pull: c.pull, push: c.push }));
});
test('hundreds of entries', async () => {
  const c = cloud(), a = device(c), b = device(c);
  a.entries = Array.from({ length: 730 }, (_, i) => entry(String(i), 'n' + i)); await a.sync(); await b.sync();
  assert.equal(b.entries.length, 730);
});

test('the cloud never sees readable text, real IDs or exact sizes', async () => {
  const c = cloud(), a = device(c);
  a.entries = [entry('1797986783782-abc', 'SECRET NOTE'), entry('2', 'x')];
  a.store('sessions', [{ id: 'm1797986783782', date: '2026-12-01', time: '07:00', seconds: 60 }]);
  await a.sync(); a.entries = [entry('2', 'x')]; await a.sync();
  const seen = JSON.stringify([...c.rows.values()]);
  for (const word of ['SECRET', '1797986783782', '2026', 'mood', 'deleted']) assert(!seen.includes(word), word);
  assert([...c.rows.values()].every((r) => r.payload.startsWith('v1.')));
  assert.equal(new Set([...c.rows.values()].map((r) => r.payload.length)).size, 1);
});
test('wrong key, wrong person, swapped or altered items are all refused', async () => {
  const item = { kind: 'entry', id: '1', text: JSON.stringify(entry('1', 'é 😀')) };
  const a = await cipher.seal(item), b = await cipher.seal({ ...item, id: '2' });
  assert.equal((await cipher.open(a)).text, item.text);
  assert.notEqual(a.payload, (await cipher.seal(item)).payload);
  for (const other of [await makeCipher(await makeRecoveryKey(), 'me'), await makeCipher(KEY, 'someone')]) await assert.rejects(other.open(a));
  await assert.rejects(cipher.open({ ...a, payload: b.payload }));
  await assert.rejects(cipher.open({ ...a, kind: 'session' }));
  const flipped = a.payload.slice(0, 40) + (a.payload[40] === 'A' ? 'B' : 'A') + a.payload.slice(41);
  await assert.rejects(cipher.open({ ...a, payload: flipped }));
  await assert.rejects(cipher.open({ ...a, payload: item.text }));
  const check = await cipher.sealCheck();
  assert.equal(await cipher.opensCheck(check), true);
  assert.equal(await (await makeCipher(await makeRecoveryKey(), 'me')).opensCheck(check), false);
});
test('recovery keys forgive messy typing and catch mistakes', async () => {
  assert.match(KEY, /^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.equal(await tidyRecoveryKey(` ${KEY.toLowerCase().replaceAll('-', ' ')} `), KEY);
  assert.equal(await tidyRecoveryKey(KEY.replaceAll('0', 'o').replaceAll('1', 'l')), KEY);
  for (const bad of ['', KEY.slice(1), KEY + 'A', KEY.replace(/^./, 'U')]) assert.equal(await tidyRecoveryKey(bad), null);
  let missed = 0;
  for (let i = 0; i < 26; i++) { const l = KEY.replaceAll('-', '').split(''); l[i] = l[i] === 'A' ? 'B' : 'A'; if (await tidyRecoveryKey(l.join(''))) missed++; }
  assert(missed <= 2);
});
test('records from before encryption are sent again, locked', async () => {
  const c = cloud(), a = device(c); a.entries = [entry('1', 'one')];
  a.store('sync', { userId: 'me', cursor: 9, items: { 'entry:1': { version: 9, text: JSON.stringify(entry('1', 'one')) } } });
  await a.sync(); assert.equal(c.rows.size, 1);
});
