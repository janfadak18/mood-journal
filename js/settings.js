// SETTINGS: the screen for reminders, backup and restore.
import { load, store } from './storage.js';
import { make, button, dateText, daysBetween, shortDate } from './helpers.js';
import { reminderFile } from './reminders.js';
import { addMissing, makeBackup, readBackup } from './backup.js';

const box = document.querySelector('#settings');
const MOST_TIMES = 6;
let tell, getJournal, journalChanged;

export function setUpSettings(options) {
  ({ tell, getJournal, journalChanged } = options);
}

export function drawSettings() {
  box.replaceChildren(reminderCard(), backupCard(), restoreCard());
}

// Returns false if you closed the share menu without choosing anything.
async function handOver(name, type, text, share) {
  const file = new File([text], name, { type });
  if (share && matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (error) {
      if (error.name === 'AbortError') return false;
      // Sharing isn't available after all, so fall through to a normal download.
    }
  }
  const link = make('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  return true;
}

// ---------- Reminders ----------

function reminderCard() {
  const times = load('reminderTimes', ['20:00']);
  const save = () => { try { store('reminderTimes', times); } catch { /* only a preference */ } };
  const card = make('section');
  const error = make('p', '', 'error');
  error.setAttribute('role', 'alert');
  card.append(make('h2', 'Daily reminders'), make('p', 'Choose when, then add them to your Calendar app, which will send the alerts.', 'details'));

  times.forEach((time, i) => {
    const row = make('div', '', 'add');
    const input = make('input');
    input.type = 'time';
    input.value = time;
    input.setAttribute('aria-label', `Reminder ${i + 1}`);
    input.addEventListener('input', () => { times[i] = input.value; error.textContent = ''; save(); });
    row.append(input);
    if (times.length > 1) {
      const remove = button('Remove', () => { times.splice(i, 1); save(); drawSettings(); }, 'quiet danger');
      remove.setAttribute('aria-label', `Remove reminder ${i + 1}`);
      row.append(remove);
    }
    card.append(row);
  });
  if (times.length < MOST_TIMES) {
    card.append(button('Add another time', () => { times.push('12:00'); save(); drawSettings(); }, 'quiet'));
  }

  card.append(error, button('Add to Calendar', async () => {
    if (times.some((time) => !time)) { error.textContent = 'Choose a time for each reminder.'; return; }
    await handOver('check-in-reminders.ics', 'text/calendar', reminderFile(times), false);
    tell('Open the reminder file to finish adding it.');
  }, 'primary'));
  card.append(make('p', 'To change or stop a reminder later, edit or delete it in Calendar. Changing it here only affects the next file you add.', 'details after'));
  return card;
}

// ---------- Backup ----------

export function backupIsDue(entries) {
  if (entries.length < 5) return false;
  const last = load('lastBackup', null);
  return !last || daysBetween(last, dateText()) >= 30;
}

function backupCard() {
  const last = load('lastBackup', null);
  const card = make('section');
  card.append(make('h2', 'Backup'),
    make('p', 'Your journal is only on this device. Save a copy somewhere safe, such as iCloud Drive.', 'details'),
    make('p', last ? `Last backup: ${shortDate(last, true)}` : 'You have not made a backup yet.'),
    button('Save a backup', async () => {
      const done = await handOver(`mood-journal-backup-${dateText()}.json`, 'application/json', makeBackup(getJournal()), true);
      if (!done) return;
      try { store('lastBackup', dateText()); } catch { /* only affects the date shown */ }
      drawSettings();
      tell('Backup file created. Check that you can find it.');
    }, 'primary'),
    make('p', 'The file is not locked. Anyone who can open it can read your journal.', 'details after'));
  return card;
}

// ---------- Restore ----------

const count = (n, name) => `${n} ${name}${n === 1 ? '' : 's'}`;

function restoreCard() {
  const card = make('section');
  const input = make('input');
  Object.assign(input, { type: 'file', id: 'backup-file', accept: '.json,application/json' });
  const label = make('label', 'Restore a backup');
  label.htmlFor = input.id;
  const result = make('div');
  result.setAttribute('role', 'status');

  input.addEventListener('change', async () => {
    result.replaceChildren();
    const file = input.files[0];
    if (!file) return;
    let backup;
    try {
      backup = readBackup(await file.text());
    } catch {
      result.append(make('p', "This isn't a complete Mood Journal backup. Nothing in your app has changed.", 'error'));
      return;
    }
    const current = getJournal();
    const entries = addMissing(current.entries, backup.entries);
    const sessions = addMissing(current.sessions, backup.sessions);
    const newEntries = entries.length - current.entries.length;
    const newSessions = sessions.length - current.sessions.length;
    if (!newEntries && !newSessions) {
      result.append(make('p', 'Everything in this backup is already in your app.'));
      return;
    }
    result.append(
      make('p', `This will add ${count(newEntries, 'check-in')} and ${count(newSessions, 'meditation session')}. Nothing already in your app will change.`),
      button('Restore', () => restore(backup), 'primary'));
  });
  card.append(label, make('p', 'Adds anything from a backup file that is missing from this device.', 'details'), input, result);
  return card;
}

function restore(backup) {
  const current = getJournal(); // read again, in case something was saved in the meantime
  const both = (a, b) => [...new Set([...a, ...b])];
  const updated = {
    entries: addMissing(current.entries, backup.entries),
    sessions: addMissing(current.sessions, backup.sessions),
    lists: {
      emotions: both(current.lists.emotions, backup.lists.emotions),
      symptoms: both(current.lists.symptoms, backup.lists.symptoms),
    },
  };
  try {
    for (const name in updated) store(name, updated[name]);
  } catch {
    // Out of space part-way through: put everything back as it was.
    try { for (const name in current) store(name, current[name]); } catch { /* original data is smaller, so this fits */ }
    tell("Couldn't restore. There may not be enough space.");
    return;
  }
  journalChanged();
  drawSettings();
  tell('Backup restored.');
}
