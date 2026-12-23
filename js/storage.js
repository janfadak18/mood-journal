// STORAGE: the app's filing cabinet.
// localStorage is a small store inside your browser. It never leaves the device.
// It only holds text, so JSON.stringify turns data into text and JSON.parse turns it back.

export function load(name, fallback) {
  const text = localStorage.getItem('mood.' + name);
  // If saved data is unreadable this throws an error, rather than quietly
  // pretending there is nothing there and overwriting your journal.
  return text === null ? fallback : JSON.parse(text);
}

export function store(name, value) {
  localStorage.setItem('mood.' + name, JSON.stringify(value));
  if (['entries', 'sessions', 'lists'].includes(name)) listeners.forEach((listener) => listener());
}

export const remove = (name) => localStorage.removeItem('mood.' + name);

// Lets the sync code know when there is something new to send.
const listeners = [];
export const whenJournalSaved = (listener) => listeners.push(listener);

// Used when logging out: takes everything personal off this device.
export function clearJournal() {
  for (const name of ['entries', 'sessions', 'lists', 'draft', 'timer', 'sync', 'login', 'recoveryKey', 'pendingKey', 'keyLater', 'lastBackup', 'welcomed']) remove(name);
}
