// MEDITATE: the timer screen and session history.
import { load, store } from './storage.js';
import { make, button, dateText, timeText, asDate } from './helpers.js';
import { meditationTotals } from './stats.js';
import { ring, wakeBell } from './bell.js';

const CHOICES = [3, 5, 10, 15, 20, 30];
const LONGEST = 180;
const box = document.querySelector('#meditate');

let sessions, minutes, timer, tell;
let showAll = false;
let parts = {}; // the pieces of the clock that change every second

// While running, the timer remembers WHEN it ends and works out what's left from
// the real clock. Counting "one second, two seconds" would go wrong if the phone
// paused the app. While paused, it remembers how much time was left instead.
const timeLeft = () => timer.endsAt === null ? timer.left : Math.max(0, timer.endsAt - Date.now());

export function setUpMeditation(showMessage) {
  tell = showMessage;
  sessions = load('sessions', []);
  minutes = load('meditationMinutes', 10);
  timer = load('timer', null); // a timer that was going when the app last closed
  if (timer) document.addEventListener('pointerdown', wakeBell, { once: true });
  setInterval(tick, 250);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { tick(); keepScreenOn(); } });
  tick();
  keepScreenOn();
}

// After a restore, read the history again.
export function reloadSessions() {
  sessions = load('sessions', []);
}

// ---------- Keeping the screen on ----------

let screenLock = null;
let asking = false;

async function keepScreenOn() {
  const wanted = () => timer !== null && timer.endsAt !== null;
  if (!wanted()) {
    screenLock?.release();
    screenLock = null;
  } else if (!asking && (!screenLock || screenLock.released) && !document.hidden) {
    asking = true;
    try {
      screenLock = await navigator.wakeLock.request('screen');
      screenLock.addEventListener('release', showAdvice);
    } catch { screenLock = null; } // not supported, or refused (such as in Low Power Mode)
    asking = false;
    if (!wanted()) { screenLock?.release(); screenLock = null; } // paused while we were asking
  }
  showAdvice();
}

function showAdvice() {
  if (!parts.advice) return;
  if (timer?.endsAt === null) parts.advice.textContent = 'Paused';
  else if (screenLock && !screenLock.released) parts.advice.textContent = 'Your screen will stay on until the bell.';
  else parts.advice.textContent = 'Keep your screen on and this app open so the bell can ring.';
}

// ---------- Timer actions ----------

function keepTimer() {
  try { store('timer', timer); } catch { /* the timer still runs while the app is open */ }
}

function begin() {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > LONGEST) {
    box.querySelector('.error').textContent = `Choose a whole number of minutes from 1 to ${LONGEST}.`;
    box.querySelector('input').focus();
    return;
  }
  try { store('meditationMinutes', minutes); } catch { /* only a preference */ }
  wakeBell();
  ring();
  const now = Date.now();
  timer = { startedAt: now, length: minutes * 60000, endsAt: now + minutes * 60000, left: null };
  timerChanged();
}

function pauseOrResume() {
  wakeBell();
  if (timer.endsAt === null) timer = { ...timer, endsAt: Date.now() + timer.left, left: null };
  else timer = { ...timer, left: timeLeft(), endsAt: null };
  timerChanged();
}

function timerChanged() {
  keepTimer();
  drawMeditate();
  keepScreenOn();
  box.querySelector('.primary').focus({ preventScroll: true });
}

function endEarly() {
  const done = timer.length - timeLeft();
  if (done < 60000) {
    clearTimer();
    tell('Stopped. Sessions under a minute are not saved.');
  } else {
    finish(done, 'Session saved.');
  }
}

function tick() {
  if (!timer) return;
  if (timeLeft() > 0) { showTime(); return; }
  const late = Date.now() - timer.endsAt;
  if (late < 60000) ring(3); // a bell long after the end would only be confusing
  finish(timer.length, late < 60000 ? 'Meditation finished and saved.' : 'Your meditation finished while the app was paused. It has been saved.');
}

function finish(milliseconds, message) {
  const start = new Date(timer.startedAt);
  const session = { id: `m${timer.startedAt}`, date: dateText(start), time: timeText(start), seconds: Math.round(milliseconds / 1000) };
  try {
    const updated = [...load('sessions', []).filter((s) => s.id !== session.id), session];
    store('sessions', updated);
    sessions = updated;
  } catch {
    message = "Your session finished, but it couldn't be saved.";
  }
  clearTimer();
  tell(message);
}

function clearTimer() {
  timer = null;
  keepTimer();
  keepScreenOn();
  drawMeditate();
}

function deleteSession(session) {
  if (!confirm("Delete this session? This can't be undone.")) return;
  try {
    const updated = load('sessions', []).filter((s) => s.id !== session.id);
    store('sessions', updated);
    sessions = updated;
  } catch {
    tell("Couldn't delete that session.");
    return;
  }
  drawMeditate();
  tell('Session deleted.');
}

// ---------- Drawing ----------

export function drawMeditate() {
  box.replaceChildren(timer ? clockCard() : chooseCard(), ...historyCards());
}

function chooseCard() {
  parts = {};
  const card = make('section');
  const chips = make('div', '', 'chips');
  const other = make('input');
  const error = make('p', '', 'error');
  error.setAttribute('role', 'alert');

  for (const choice of CHOICES) {
    const b = button(`${choice} min`, () => {
      minutes = choice;
      other.value = '';
      error.textContent = '';
      showChoice();
    });
    b.dataset.minutes = choice;
    chips.append(b);
  }
  const showChoice = () => {
    for (const b of chips.children) b.setAttribute('aria-pressed', Number(b.dataset.minutes) === minutes);
  };

  Object.assign(other, { id: 'other-minutes', type: 'number', inputMode: 'numeric', min: 1, max: LONGEST, placeholder: `1 to ${LONGEST}` });
  if (!CHOICES.includes(minutes) && !Number.isNaN(minutes)) other.value = minutes;
  other.addEventListener('input', () => {
    minutes = other.value === '' ? NaN : Number(other.value);
    error.textContent = '';
    showChoice();
  });
  const label = make('label', 'Or type the minutes', 'other-label');
  label.htmlFor = other.id;

  showChoice();
  card.append(make('h2', 'How long would you like?'), chips, label, other, error,
    button('Start', begin, 'primary start'),
    button('Test the bell', () => { wakeBell(); ring(); }, 'quiet wide'));
  return card;
}

function clockCard() {
  const card = make('section', '', 'clock-card');
  const clock = make('div', '', 'clock');
  const time = make('div', '', 'time');
  time.setAttribute('role', 'timer');
  clock.append(time);
  parts = { clock, time, advice: make('p', '', 'details') };
  card.append(clock, parts.advice,
    button(timer.endsAt === null ? 'Resume' : 'Pause', pauseOrResume, 'primary'),
    button('End now', endEarly, 'quiet wide'));
  showTime();
  showAdvice();
  return card;
}

function showTime() {
  if (!parts.time) return;
  const seconds = Math.ceil(timeLeft() / 1000);
  parts.time.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  parts.clock.style.setProperty('--done', `${(1 - timeLeft() / timer.length) * 100}%`);
}

function historyCards() {
  if (!sessions.length) {
    const empty = make('section');
    empty.append(make('h2', 'No sessions yet'), make('p', 'Finished meditations will appear here.', 'details'));
    return [empty];
  }
  const totals = meditationTotals(sessions, dateText());
  const summary = make('section', '', 'summary');
  const facts = make('dl');
  for (const [name, value] of [['This week', `${totals.week} min`], ['All time', `${totals.all} min`], ['Sessions', sessions.length]]) {
    const fact = make('div');
    fact.append(make('dt', name), make('dd', value));
    facts.append(fact);
  }
  summary.append(facts);

  const card = make('section');
  const list = make('ul', '', 'sessions');
  const newestFirst = [...sessions].sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  for (const session of showAll ? newestFirst : newestFirst.slice(0, 5)) {
    const row = make('li');
    const when = make('div');
    const day = asDate(session.date).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const clock = new Date(`${session.date}T${session.time}`).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' });
    when.append(make('strong', `${Math.round(session.seconds / 60)} min`), make('div', `${day}, ${clock}`, 'details'));
    const remove = button('Delete', () => deleteSession(session), 'quiet danger');
    remove.setAttribute('aria-label', `Delete session from ${day}, ${clock}`);
    row.append(when, remove);
    list.append(row);
  }
  card.append(make('h2', 'Your sessions'), list);
  if (newestFirst.length > 5) {
    card.append(button(showAll ? 'Show fewer' : `Show all ${newestFirst.length}`, () => { showAll = !showAll; drawMeditate(); }, 'quiet wide'));
  }
  return [summary, card];
}
