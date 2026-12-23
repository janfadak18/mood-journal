// BACKUP: packs your journal into one file, and checks a file before letting it back in.

export function makeBackup({ entries, sessions, lists }) {
  return JSON.stringify({ app: 'mood-journal', version: 1, savedAt: new Date().toISOString(), entries, sessions, lists }, null, 2);
}

const isText = (value) => typeof value === 'string';
const isDate = (value) => isText(value) && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value); // rejects 31 February
const isTime = (value) => isText(value) && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

function check(ok) {
  if (!ok) throw new Error('Damaged backup');
}

// Each item is rebuilt from only the parts we expect, so anything odd is left behind.
export function readEntry(e) {
  check(isObject(e) && isText(e.id) && e.id && isDate(e.date) && isTime(e.time));
  check(Number.isInteger(e.mood) && e.mood >= 1 && e.mood <= 10);
  check(Array.isArray(e.emotions) && e.emotions.every(isText) && isText(e.notes));
  check(isObject(e.symptoms) && Object.values(e.symptoms).every((s) => [null, 1, 2, 3].includes(s)));
  check(isText(e.sleep) && (e.sleep === '' || (Number(e.sleep) >= 0 && Number(e.sleep) <= 24)));
  return {
    id: e.id, date: e.date, time: e.time, mood: e.mood, emotions: [...e.emotions],
    symptoms: { ...e.symptoms }, sleep: e.sleep, notes: e.notes,
  };
}

export function readSession(s) {
  check(isObject(s) && isText(s.id) && s.id && isDate(s.date) && isTime(s.time));
  check(Number.isFinite(s.seconds) && s.seconds >= 0);
  return { id: s.id, date: s.date, time: s.time, seconds: s.seconds };
}

export function readLists(lists) {
  check(isObject(lists));
  const names = (list) => { check(Array.isArray(list) && list.every(isText)); return [...list]; };
  return { emotions: names(lists.emotions), symptoms: names(lists.symptoms) };
}

export function readBackup(text) {
  const data = JSON.parse(text);
  check(isObject(data) && data.app === 'mood-journal' && data.version === 1);
  check(Array.isArray(data.entries) && Array.isArray(data.sessions));
  return {
    entries: data.entries.map(readEntry),
    sessions: data.sessions.map(readSession),
    lists: readLists(data.lists),
  };
}

// Add what's missing. If something is in both places, keep the version already in the app.
export function addMissing(current, extra) {
  const known = new Set(current.map((item) => item.id));
  const missing = extra.filter((item) => !known.has(item.id) && known.add(item.id));
  return [...current, ...missing];
}
