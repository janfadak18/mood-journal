// JAVASCRIPT: what the app DOES.
import { load, store } from './storage.js';
import { make, button, dateText, timeText, asDate, addDays, shortDate, moodColour } from './helpers.js';
import { monthGrid } from './calendar.js';
import { average, averageMood, averageSleep, between, dailyMoods, oneDecimal, symptomDays, weeklyMoods, weekStart } from './stats.js';
import { countBars, moodLine, numbersTable, weekBars } from './charts.js';
import { drawMeditate, reloadSessions, setUpMeditation } from './meditate.js';
import { drawWelcomeInto, needsKey, setUpAccount } from './account.js';
import { backupIsDue, drawSettings, setUpSettings } from './settings.js';

const $ = (selector) => document.querySelector(selector); // shortcut: find something on the page

const STRENGTHS = ['Mild', 'Moderate', 'Severe']; // saved as 1, 2, 3
const STARTING_LISTS = {
  emotions: ['Calm', 'Happy', 'Hopeful', 'Grateful', 'Sad', 'Worried', 'Angry', 'Lonely', 'Overwhelmed', 'Numb'],
  symptoms: ['Anxiety', 'Low energy', 'Irritability', 'Trouble concentrating', 'Racing thoughts', 'Loss of interest', 'Appetite change', 'Restlessness'],
};
const HEADINGS = { emotions: 'What are you feeling?', symptoms: 'Any symptoms?' };

// ---------- Small helpers ----------

const blankEntry = (date = dateText()) => ({
  id: null, date, time: timeText(), mood: null,
  emotions: [], symptoms: {}, sleep: '', notes: '',
});
const hasContent = (e) => Boolean(e.mood || e.emotions.length || Object.keys(e.symptoms).length || e.sleep !== '' || e.notes.trim());

// ---------- The app's memory while it is open ----------

let entries, lists, entry, mode;
let screen = 'journal';
let listScreen = 'history';  // where to return after editing: Entries or Calendar
let dateChosen = false;      // true once you pick a date yourself, so the app won't reset it
let selectedDay = dateText();
let shownMonth = new Date();
let trendWeeks = 4;          // how far back the dashboard looks
const editingList = { emotions: false, symptoms: false };

// An unfinished check-in is kept, in case the phone closes the app halfway through.
function openDraft() {
  const draft = load('draft', null);
  entry = draft && hasContent(draft) ? draft : blankEntry();
  dateChosen = false;
}

function keepDraft() {
  if (entry.id) return; // changes to an old entry only count once you press Save
  try { store('draft', entry); } catch { /* pressing Save reports storage problems */ }
}

// ---------- Drawing the journal screen ----------

function drawMoods() {
  $('#moods').replaceChildren(...Array.from({ length: 10 }, (_, i) => {
    const mood = i + 1;
    const b = button(mood, () => {
      entry.mood = mood;
      $('#error').textContent = '';
      for (const other of $('#moods').children) other.setAttribute('aria-pressed', other === b);
      keepDraft();
    });
    b.style.setProperty('--mood', moodColour(mood));
    b.setAttribute('aria-pressed', entry.mood === mood);
    return b;
  }));
}

// Emotions are a simple list. Symptoms also remember a strength, e.g. { Anxiety: 2 }.
const isPicked = (kind, name) => kind === 'emotions' ? entry.emotions.includes(name) : Object.hasOwn(entry.symptoms, name);

function togglePick(kind, name) {
  if (kind === 'emotions') {
    entry.emotions = isPicked(kind, name) ? entry.emotions.filter((e) => e !== name) : [...entry.emotions, name];
  } else if (isPicked(kind, name)) {
    delete entry.symptoms[name];
  } else {
    entry.symptoms[name] = null; // strength not chosen yet
  }
  keepDraft();
}

function drawPicker(kind) {
  const editing = editingList[kind];
  const box = $('#' + kind);
  const picked = kind === 'emotions' ? entry.emotions : Object.keys(entry.symptoms);
  const names = editing ? lists[kind] : [...new Set([...lists[kind], ...picked])];

  const header = make('header');
  header.append(make('h2', HEADINGS[kind]), button(editing ? 'Done' : 'Edit list', () => {
    editingList[kind] = !editing;
    drawPicker(kind);
    box.querySelector('header button').focus();
  }, 'quiet'));

  const chips = make('div', '', 'chips');
  names.forEach((name, index) => {
    const b = button(editing ? `${name} ×` : name, () => {
      if (editing) saveList(kind, lists[kind].filter((n) => n !== name));
      else togglePick(kind, name);
      drawPicker(kind);
      // Redrawing replaces the buttons, so put keyboard focus back where it was.
      (box.querySelectorAll('.chips button')[index] ?? box.querySelector('header button')).focus({ preventScroll: true });
    });
    if (editing) b.setAttribute('aria-label', `Remove ${name}`);
    else b.setAttribute('aria-pressed', isPicked(kind, name));
    chips.append(b);
  });
  box.replaceChildren(header, chips);

  if (editing) box.append(addRow(kind));
  else if (kind === 'symptoms') picked.forEach((name) => box.append(strengthRow(name)));
}

function addRow(kind) {
  const row = make('div', '', 'add');
  const input = make('input');
  input.maxLength = 40;
  input.placeholder = 'Add your own';
  input.setAttribute('aria-label', `Add to ${kind}`);
  const add = () => {
    const name = input.value.trim();
    if (!name) return;
    if (!lists[kind].some((n) => n.toLowerCase() === name.toLowerCase())) saveList(kind, [...lists[kind], name]);
    drawPicker(kind);
    $(`#${kind} .add input`).focus();
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); add(); } // don't save the whole check-in
  });
  row.append(input, button('Add', add, 'quiet'));
  return row;
}

function strengthRow(name) {
  const row = make('div', '', 'strength');
  const choices = make('div', '', 'switch');
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-label', `${name} strength`);
  STRENGTHS.forEach((label, i) => {
    const b = button(label, () => {
      entry.symptoms[name] = i + 1;
      for (const other of choices.children) other.setAttribute('aria-pressed', other === b);
      keepDraft();
    });
    b.setAttribute('aria-pressed', entry.symptoms[name] === i + 1);
    choices.append(b);
  });
  row.append(make('p', `${name}: how strong?`), choices);
  return row;
}

function saveList(kind, names) {
  try {
    const updated = { ...lists, [kind]: names };
    store('lists', updated);
    lists = updated;
  } catch {
    showMessage("Couldn't save that list change.");
  }
}

function drawMode() {
  document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === mode));
  $('#full-fields').hidden = mode === 'quick';
}

function drawJournal() {
  drawMode();
  drawMoods();
  drawPicker('emotions');
  drawPicker('symptoms');
  for (const field of ['sleep', 'notes', 'date', 'time']) $('#' + field).value = entry[field];
  $('#date').max = dateText();
  $('#error').textContent = '';
  $('#save').textContent = entry.id ? 'Save changes' : 'Save check-in';
  $('#cancel-edit').hidden = !entry.id;
}

// ---------- Saving ----------

function findProblem() {
  if (!entry.mood) return ['Choose a mood from 1 to 10 first.', $('#moods button')];
  const sleep = $('#sleep');
  if (sleep.validity.badInput || (entry.sleep !== '' && !(entry.sleep >= 0 && entry.sleep <= 24))) {
    mode = 'full'; // the sleep box is hidden in quick mode
    drawMode();
    return ['Sleep needs to be between 0 and 24 hours.', sleep];
  }
  if (!entry.date || !entry.time) return ['Choose a date and time.', $(entry.date ? '#time' : '#date')];
  if (entry.date > dateText()) return ["The date can't be in the future.", $('#date')];
  return null;
}

function saveEntry(event) {
  event.preventDefault(); // stop the browser reloading the page
  const problem = findProblem();
  if (problem) {
    $('#error').textContent = problem[0];
    problem[1].focus();
    return;
  }
  const wasEditing = Boolean(entry.id);
  const saved = { ...entry, id: entry.id ?? `${Date.now()}-${Math.random().toString(36).slice(2)}` };
  try {
    // Re-read first, in case the app is also open in another tab.
    const updated = [...load('entries', []).filter((e) => e.id !== saved.id), saved];
    store('entries', updated);
    entries = updated;
  } catch {
    $('#error').textContent = "This couldn't be saved. Your check-in is still here, so copy your notes before closing.";
    return;
  }
  if (!wasEditing) {
    entry = blankEntry();
    keepDraft();
  }
  openDraft();
  drawJournal();
  if (listScreen === 'calendar') pickDay(saved.date);
  showScreen(listScreen);
  if (saved.mood <= 2) showMessage("Saved. You don't have to handle a hard day alone.", true);
  else showMessage(wasEditing ? 'Changes saved.' : 'Check-in saved.');
}

// ---------- Entries screen ----------

function drawHistory() {
  const box = $('#history');
  if (!entries.length) {
    const empty = make('section');
    empty.append(make('h2', 'No entries yet'), make('p', 'Your saved check-ins will appear here, newest first.'));
    box.replaceChildren(empty);
    return;
  }
  box.replaceChildren(...newestFirst(entries).map(entryCard));
  if (backupIsDue(entries)) {
    const note = make('div', '', 'backup-note');
    note.append(make('span', "Your journal hasn't been backed up lately."), button('Back up', () => showScreen('settings'), 'quiet'));
    box.prepend(note);
  }
}

const newestFirst = (list) => [...list].reverse().sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));

function entryCard(e) {
  const card = make('section', '', 'entry');
  const score = make('div', e.mood, 'score');
  score.style.setProperty('--mood', moodColour(e.mood));
  score.setAttribute('role', 'img');
  score.setAttribute('aria-label', `Mood ${e.mood} out of 10`);

  const when = new Date(`${e.date}T${e.time}`);
  const body = make('div');
  body.append(make('h2', when.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })));
  const symptoms = Object.entries(e.symptoms).map(([name, s]) => s ? `${name} (${STRENGTHS[s - 1].toLowerCase()})` : name);
  const details = [
    when.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }),
    e.emotions.length && `Feeling: ${e.emotions.join(', ')}`,
    symptoms.length && `Symptoms: ${symptoms.join(', ')}`,
    e.sleep !== '' && `Sleep: ${Number(e.sleep)} hours`,
  ].filter(Boolean);
  body.append(make('p', details.join('\n'), 'details'));
  if (e.notes.trim()) body.append(make('p', e.notes));

  const actions = make('div', '', 'actions');
  actions.append(
    button('Edit', () => {
      entry = structuredClone(e); // work on a copy, so Cancel really cancels
      mode = 'full';
      drawJournal();
      showScreen('journal');
    }, 'quiet'),
    button('Delete', () => deleteEntry(e), 'quiet danger'),
  );
  body.append(actions);
  card.append(score, body);
  return card;
}

function deleteEntry(e) {
  if (!confirm("Delete this entry? This can't be undone.")) return;
  try {
    const updated = load('entries', []).filter((other) => other.id !== e.id);
    store('entries', updated);
    entries = updated;
  } catch {
    showMessage("Couldn't delete that entry.");
    return;
  }
  if (entry.id === e.id) { openDraft(); drawJournal(); }
  drawScreen();
  showMessage('Entry deleted.');
}

// ---------- Calendar screen ----------

function pickDay(text) {
  selectedDay = text;
  shownMonth = asDate(text);
}

function changeMonth(step) {
  shownMonth = new Date(shownMonth.getFullYear(), shownMonth.getMonth() + step, 1);
  selectedDay = null;
  drawCalendar();
  // Redrawing replaces the arrows, so keep keyboard focus on the arrow that was used.
  const arrow = $(step < 0 ? '#previous-month' : '#next-month');
  (arrow.disabled ? $('#previous-month') : arrow).focus({ preventScroll: true });
}

function drawCalendar() {
  const now = new Date();
  const isThisMonth = shownMonth.getFullYear() === now.getFullYear() && shownMonth.getMonth() === now.getMonth();

  const previous = button('‹', () => changeMonth(-1), 'arrow');
  previous.id = 'previous-month';
  previous.setAttribute('aria-label', 'Previous month');
  const next = button('›', () => changeMonth(1), 'arrow');
  next.id = 'next-month';
  next.setAttribute('aria-label', 'Next month');
  next.disabled = isThisMonth;
  const title = make('h2', shownMonth.toLocaleDateString('en-AU', { month: 'long', year: 'numeric' }));
  title.setAttribute('aria-live', 'polite');
  const header = make('header', '', 'month-header');
  header.append(previous, title, next);

  const card = make('section');
  card.append(header, monthGrid(shownMonth, entries, selectedDay, (text) => {
    selectedDay = text;
    drawCalendar();
    $(`[data-date="${text}"]`).focus({ preventScroll: true });
  }));
  if (!isThisMonth) {
    card.append(button('Back to today', () => { pickDay(dateText()); drawCalendar(); }, 'quiet wide'));
  }
  $('#calendar').replaceChildren(card, ...drawDay());
}

// The selected day's check-ins, shown under the month.
function drawDay() {
  if (!selectedDay) return [make('p', 'Tap a day to see its check-ins.', 'details')];
  const dayEntries = newestFirst(entries.filter((e) => e.date === selectedDay));
  const name = asDate(selectedDay).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' });
  const intro = make('div', '', 'day-intro');
  intro.append(make('h2', name));
  if (!dayEntries.length) intro.append(make('p', 'No check-ins on this day.', 'details'));
  if (dayEntries.length > 1) {
    intro.append(make('p', `${dayEntries.length} check-ins, average mood ${oneDecimal(averageMood(dayEntries))}`, 'details'));
  }
  return [intro, ...dayEntries.map(entryCard), button('Add a check-in for this day', addForDay, 'primary')];
}

function addForDay() {
  openDraft();
  const unfinished = hasContent(entry);
  if (!unfinished) {
    entry = blankEntry(selectedDay);
    dateChosen = true;
  }
  drawJournal();
  showScreen('journal');
  if (unfinished) showMessage('Finish this check-in first, then add another.');
}

// ---------- Trends screen (the dashboard) ----------

function drawTrends() {
  const today = dateText();
  const from = addDays(weekStart(today), -7 * (trendWeeks - 1)); // whole weeks, including this one
  const shown = between(entries, from, today);
  const box = $('#trends');

  const range = make('div', '', 'switch');
  range.setAttribute('role', 'group');
  range.setAttribute('aria-label', 'How far back to look');
  for (const weeks of [4, 12, 26]) {
    const b = button(`${weeks} weeks`, () => {
      trendWeeks = weeks;
      drawTrends();
      box.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
    });
    b.setAttribute('aria-pressed', weeks === trendWeeks);
    range.append(b);
  }

  if (!shown.length) {
    const empty = make('section');
    empty.append(make('h2', entries.length ? 'Nothing in this period' : 'No trends yet'),
      make('p', entries.length ? 'Try looking further back.' : 'Save a few check-ins and your patterns will start to appear here.'));
    box.replaceChildren(range, empty);
    return;
  }

  const days = dailyMoods(shown);
  const weeks = weeklyMoods(days, from, trendWeeks);
  const symptoms = symptomDays(shown);
  const card = (title, ...contents) => {
    const section = make('section');
    section.append(make('h2', title), ...contents);
    return section;
  };

  box.replaceChildren(range, summaryCard(shown, days, from));
  const width = box.clientWidth - 32; // the card has 16 pixels of space on each side
  box.append(
    card('Mood by day', ...moodLine(days, from, trendWeeks, width),
      numbersTable(['Day', 'Mood'], [...days].reverse().map((d) => [shortDate(d.date, true), oneDecimal(d.mood)]))),
    card('Average mood by week', ...weekBars(weeks, from, width),
      numbersTable(['Week of', 'Average', 'Days'],
        [...weeks].reverse().map((w) => [shortDate(w.start), w.mood === null ? 'None' : oneDecimal(w.mood), w.days]))),
    card('Most common symptoms', ...(symptoms.length
      ? [countBars(symptoms.slice(0, 6)), make('p', 'Counts the days you recorded each symptom.', 'details')]
      : [make('p', 'None recorded in this period. You can add symptoms in a Full check-in.', 'details')])),
  );
}

function summaryCard(shown, days, from) {
  const section = make('section', '', 'summary');
  const mood = oneDecimal(average(days.map((d) => d.mood)));
  const sleep = averageSleep(shown);
  const facts = make('dl');
  for (const [name, value] of [
    ['Average mood', mood],
    ['Check-in days', days.length],
    ['Average sleep', sleep === null ? 'Not recorded' : `${oneDecimal(sleep)} h`],
  ]) {
    const fact = make('div');
    fact.append(make('dt', name), make('dd', value, sleep === null && name === 'Average sleep' ? 'missing' : ''));
    facts.append(fact);
  }
  section.append(facts);

  // Only compare when both periods have enough days to be worth comparing.
  const before = dailyMoods(between(entries, addDays(from, -7 * trendWeeks), addDays(from, -1)));
  if (days.length >= 3 && before.length >= 3) {
    const change = oneDecimal(mood - oneDecimal(average(before.map((d) => d.mood))));
    const words = change === 0 ? 'the same as' : `${Math.abs(change)} ${change > 0 ? 'higher' : 'lower'} than`;
    section.append(make('p', `Average mood is ${words} the ${trendWeeks} weeks before.`, 'details'));
  }
  return section;
}

// ---------- Moving around ----------

function drawScreen() {
  if (screen === 'history') drawHistory();
  if (screen === 'calendar') drawCalendar();
  if (screen === 'trends') drawTrends();
  if (screen === 'meditate') drawMeditate();
  if (screen === 'settings') drawSettings();
}

function journalTitle() {
  if (entry.id) return 'Edit entry';
  if (!entry.date || entry.date === dateText()) return 'Check in';
  return `For ${asDate(entry.date).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}`;
}

// Only for new people: anyone with a login or a journal on this device skips it.
const isNew = () => !load('welcomed', false) && !load('login', null)
  && load('entries', null) === null && load('sessions', null) === null;

function drawWelcome() {
  const box = $('#welcome');
  drawWelcomeInto(box, (message) => {
    try { store('welcomed', true); } catch { /* they will just see this page again */ }
    box.replaceChildren();
    showScreen('journal');
    if (message) showMessage(message);
  });
  if (!$('.install').hidden) box.prepend($('.install').cloneNode(true)); // iPhone Safari: install first
}

function showScreen(name) {
  screen = name;
  if (name === 'history' || name === 'calendar') listScreen = name;
  $('#journal').hidden = name !== 'journal';
  $('#history').hidden = name !== 'history';
  $('#calendar').hidden = name !== 'calendar';
  $('#trends').hidden = name !== 'trends';
  $('#meditate').hidden = name !== 'meditate';
  $('#settings').hidden = name !== 'settings';
  $('#welcome').hidden = name !== 'welcome';
  // Nothing else to visit until they have chosen. Get support stays available.
  $('nav').hidden = name === 'welcome';
  $('#open-settings').hidden = name === 'welcome';
  $('#screen-title').textContent = { journal: journalTitle(), history: 'Entries', calendar: 'Calendar', trends: 'Trends', meditate: 'Meditate', settings: 'Settings', welcome: 'Welcome' }[name];
  document.querySelectorAll('[data-screen]').forEach((b) => {
    if (b.dataset.screen === name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  drawScreen();
  $('#message').hidden = true;
  window.scrollTo(0, 0);
}

let messageTimer;
function showMessage(text, offerSupport = false) {
  $('#message span').textContent = text;
  $('#message-support').hidden = !offerSupport;
  $('#message').hidden = false;
  clearTimeout(messageTimer);
  // The support message stays until you move to another screen.
  if (!offerSupport) messageTimer = setTimeout(() => { $('#message').hidden = true; }, 4000);
}

// ---------- Start: connect buttons to actions ----------

function start() {
  entries = load('entries', []);
  lists = load('lists', STARTING_LISTS);
  mode = load('mode', 'quick');
  openDraft();

  $('#journal').addEventListener('submit', saveEntry);
  for (const field of ['sleep', 'notes', 'date', 'time']) {
    $('#' + field).addEventListener('input', (event) => {
      entry[field] = event.target.value;
      if (field === 'date' || field === 'time') {
        dateChosen = true;
        $('#screen-title').textContent = journalTitle();
      }
      keepDraft();
    });
  }
  document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
    mode = b.dataset.mode;
    try { store('mode', mode); } catch { /* only a preference, safe to ignore */ }
    drawMode();
  }));
  document.querySelectorAll('[data-screen]').forEach((b) => b.addEventListener('click', () => {
    // Opening an untouched check-in from the menu always starts at today.
    if (b.dataset.screen === 'journal' && screen !== 'journal' && !entry.id && !hasContent(entry)) {
      openDraft();
      drawJournal();
    }
    showScreen(b.dataset.screen);
  }));
  $('#cancel-edit').addEventListener('click', () => { openDraft(); drawJournal(); showScreen(listScreen); });

  // Coming back to an untouched form later? Refresh its date and time.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !entry.id && !dateChosen && !hasContent(entry)) { entry = blankEntry(); drawJournal(); }
    if (!document.hidden && screen !== 'settings') drawScreen(); // the day may have changed
  });

  // Charts are drawn to fit, so redraw them if the width changes (such as turning the phone).
  let lastWidth = innerWidth;
  window.addEventListener('resize', () => {
    if (innerWidth !== lastWidth && screen === 'trends') drawTrends();
    lastWidth = innerWidth;
  });

  // Someone else changed the saved journal (a restore or a sync), so read it again.
  const journalChanged = () => {
    entries = load('entries', []);
    lists = load('lists', STARTING_LISTS);
    reloadSessions();
    drawPicker('emotions');
    drawPicker('symptoms');
    if (screen !== 'settings') drawScreen();
  };
  setUpSettings({
    tell: showMessage,
    getJournal: () => ({ entries: load('entries', []), sessions: load('sessions', []), lists: load('lists', STARTING_LISTS) }),
    journalChanged,
  });
  drawJournal();
  setUpAccount({ tell: showMessage, journalChanged });
  // navigator.standalone is false in iPhone Safari and true when opened from the Home Screen.
  $('.install').hidden = !(navigator.standalone === false && navigator.maxTouchPoints > 0);
  if (isNew() || (needsKey() && !load('keyLater', false))) {
    drawWelcome();
    showScreen('welcome');
  } else {
    showScreen('journal');
  }
  setUpMeditation(showMessage);
  // Ask the browser not to clear the journal if the device runs low on space.
  navigator.storage?.persist?.().catch(() => {});
}

// Support works even if something goes wrong with saved data, so it is connected first.
$('#open-support').addEventListener('click', () => $('#support').showModal());
$('#message-support').addEventListener('click', () => $('#support').showModal());
$('#close-support').addEventListener('click', () => $('#support').close());
$('#close-privacy').addEventListener('click', () => $('#privacy').close());

try {
  start();
} catch (error) {
  console.error(error);
  $('main').replaceChildren(make('p', "Your saved journal couldn't be opened. Nothing has been deleted. Please don't clear your browser data."));
  $('nav').hidden = true;
}

// Offline use is only switched on for the published app (https). On your Mac it would
// keep showing saved copies of the files, and hide the changes you are trying out.
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch((error) => console.error(error));
}
