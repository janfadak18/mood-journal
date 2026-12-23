// ACCOUNT: the login card in Settings, and deciding when to sync.
import { load, store, remove, clearJournal, whenJournalSaved } from './storage.js';
import { make, button, face, privacyButton } from './helpers.js';
import { CloudError, changePassword, currentLogin, deleteAccount, getKeyCheck, logIn, pull, push, saveKeyCheck, signOut } from './cloud.js';
import { handOver } from './files.js';
import { makeCipher, makeRecoveryKey, tidyRecoveryKey } from './secret.js';
import { sync } from './sync.js';

let tell, journalChanged;
let status = '';
let card = null;
let timer;

export function setUpAccount(options) {
  ({ tell, journalChanged } = options);
  whenJournalSaved(() => syncSoon(2000));
  window.addEventListener('online', () => syncSoon(0));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncSoon(0); });
  syncSoon(0);
}

// The key is kept on this device, so you only type it once per device.
const myKey = (login = currentLogin()) => {
  const saved = load('recoveryKey', null);
  return saved && saved.userId === login?.userId ? saved.key : null;
};
export const needsKey = () => Boolean(currentLogin()) && !myKey();

function syncSoon(delay) {
  if (!currentLogin() || needsKey()) return;
  clearTimeout(timer);
  timer = setTimeout(syncNow, delay);
}

function setStatus(text) {
  status = text;
  const line = card?.querySelector('.sync-status');
  if (line) line.textContent = text;
}

// Returns true if everything is safely in the cloud.
async function syncNow() {
  const login = currentLogin();
  if (!login || !myKey(login)) return false;
  setStatus('Syncing…');
  try {
    // The lock stops two open tabs from syncing at the same moment.
    const changed = await navigator.locks.request('mood-sync', async () => {
      const cipher = await makeCipher(myKey(login), login.userId);
      return sync({ userId: login.userId, load, store, pull, push, cipher });
    });
    if (changed) journalChanged();
    setStatus(`Synced at ${new Date().toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}`);
    return true;
  } catch (error) {
    if (error instanceof CloudError && error.code === 'signed_out') {
      setStatus('');
      drawInto();
      tell('Please log in again to keep syncing.');
    } else if (!navigator.onLine || error instanceof TypeError || error.name === 'TimeoutError') {
      setStatus("Can't connect. Your entries are saved here and will sync later.");
    } else {
      console.error(error);
      setStatus("Couldn't sync. Your entries are still saved on this device.");
    }
    return false;
  }
}

// ---------- The card ----------

export function accountCard() {
  card = make('section');
  drawInto();
  return card;
}

function drawInto() {
  if (!card) return;
  const login = currentLogin();
  if (needsKey()) keyStep(card, () => { drawInto(); syncNow(); });
  else if (login) card.replaceChildren(...signedIn(login));
  else {
    card.replaceChildren(make('h2', 'Sync between devices'),
      make('p', 'Optional. Log in to see your journal on your other devices. You need an invitation.', 'details'),
      ...loginForm(drawInto));
  }
}

const SHORTEST = 12;

function field(label, settings) {
  const input = Object.assign(make('input'), settings);
  const name = make('label', label);
  name.htmlFor = input.id;
  return { input, parts: [name, input] };
}

// A real form lets iPhones and password managers offer to fill in and save passwords.
function form(contents, action) {
  const element = make('form', '', 'login');
  element.noValidate = true;
  element.append(...contents);
  element.addEventListener('submit', (event) => { event.preventDefault(); action(); });
  return element;
}

function submitButton(text) {
  const element = make('button', text, 'primary');
  element.type = 'submit';
  return element;
}

function errorLine() {
  const error = make('p', '', 'error');
  error.setAttribute('role', 'alert');
  return error;
}

function explain(problem, wrongPassword) {
  if (problem.status === 429) return 'Too many tries. Wait a few minutes, then try again.';
  if (problem.code === 'invalid_credentials') return wrongPassword;
  if (problem.code === 'weak_password') return 'That password is too easy to guess. Try a longer one.';
  if (problem.code === 'same_password') return 'Choose a password that is different from your current one.';
  if (problem instanceof CloudError) return "That didn't work. Please try again later.";
  return "Couldn't connect. Check your internet and try again.";
}

// The first thing new people see. "done" runs once they have made a choice.
export function drawWelcomeInto(box, done) {
  const finish = () => { done('Your journal is syncing.'); syncNow(); };
  if (needsKey()) {
    const step = make('section');
    box.replaceChildren(step, button('Not now', () => { store('keyLater', true); done('You can turn on syncing later in Settings.'); }, 'quiet wide'), privacyButton());
    keyStep(step, finish);
    return;
  }
  const login = make('section');
  login.append(make('h2', 'Log in'),
    make('p', 'For people who have been invited. Your journal will appear on every device you log in to.', 'details'),
    ...loginForm(() => { if (needsKey()) drawWelcomeInto(box, done); else finish(); }));
  const without = make('section');
  without.append(make('h2', 'No account?'),
    make('p', 'You can keep your journal on this device only, and log in later from Settings if you change your mind.', 'details'),
    button('Use without an account', () => done(''), 'secondary'));
  const faces = make('div', '', 'greeting');
  faces.append(...[3, 5, 7, 10].map(face));
  box.replaceChildren(faces, make('p', 'A private place to track your mood, notice patterns and meditate.', 'welcome-intro'), login, without, privacyButton());
}

function loginForm(loggedIn) {
  const email = field('Email', { id: 'login-email', type: 'email', autocomplete: 'username', autocapitalize: 'off' });
  const password = field('Password', { id: 'login-password', type: 'password', autocomplete: 'current-password' });
  const error = errorLine();
  const go = submitButton('Log in');
  const attempt = async () => {
    if (go.disabled) return;
    const address = email.input.value.trim().toLowerCase();
    if (!address || !email.input.checkValidity()) { error.textContent = 'Enter your email address.'; email.input.focus(); return; }
    if (!password.input.value) { error.textContent = 'Enter your password.'; password.input.focus(); return; }
    error.textContent = '';
    go.disabled = true;
    try {
      await logIn(address, password.input.value, (userId) => {
        const owner = load('recoveryKey', null)?.userId ?? load('sync', null)?.userId;
        if (owner && owner !== userId) throw new Error('other account');
      });
    } catch (problem) {
      error.textContent = problem.message === 'other account'
        ? 'This device holds a journal from a different account. Log in with that account first, then log out.'
        : explain(problem, "That email and password don't match an account.");
      if (problem.message === 'other account' && !go.parentElement.querySelector('.remove-old')) {
        go.after(button('Remove the old journal from this device', () => {
          if (!confirm("Remove the old journal from this device? Anything that hasn't synced or been backed up will be lost.")) return;
          clearJournal();
          location.reload();
        }, 'quiet danger wide remove-old'));
      }
      go.disabled = false;
      return;
    }
    loggedIn();
    syncNow();
  };
  return [form([...email.parts, ...password.parts, error, go], attempt)];
}

// ---------- Recovery key ----------

const keyFile = (key) => `Mood Journal recovery key

${key}

You need this key, as well as your password, to open your journal on a new device.
Keep it private. If you lose it and all your devices, nobody can recover your entries.
`;

function keyButtons(key) {
  const row = make('div', '', 'key-buttons');
  row.append(
    button('Copy', async () => {
      try { await navigator.clipboard.writeText(key); tell('Copied. Paste it somewhere safe.'); } catch { tell("Couldn't copy. Write it down instead."); }
    }, 'secondary'),
    button('Save as a file', () => handOver('mood-journal-recovery-key.txt', 'text/plain', keyFile(key), true), 'secondary'));
  return row;
}

// After logging in: make a key for a new account, or ask for the key of an existing one.
async function keyStep(target, done) {
  target.replaceChildren(make('h2', 'Recovery key'), make('p', 'Checking your account…', 'details'));
  let check;
  try {
    check = await getKeyCheck();
  } catch (problem) {
    if (problem.code === 'signed_out') { drawInto(); return; }
    target.replaceChildren(make('h2', 'Recovery key'), make('p', explain(problem, ''), 'error'),
      button('Try again', () => keyStep(target, done), 'primary'));
    return;
  }
  if (check) enterKey(target, check, done);
  else await createKey(target, done);
}

async function createKey(target, done) {
  const { userId } = currentLogin();
  // Keep showing the same key until setup is finished. Otherwise, refreshing the page
  // would show a new one, and the key you had already saved would be useless.
  const pending = load('pendingKey', null);
  const key = pending?.userId === userId ? pending.key : await makeRecoveryKey();
  store('pendingKey', { userId, key });
  const last = field("Last step: type the last 4 characters of your key", {
    id: 'key-check', type: 'text', autocomplete: 'off', autocapitalize: 'characters', maxLength: 4, spellcheck: false,
  });
  const error = errorLine();
  const go = submitButton('Turn on syncing');
  target.replaceChildren(make('h2', 'Save your recovery key'),
    make('p', 'Your entries are locked with this key before they leave your device. You need it to open your journal on a new device.'),
    make('p', key, 'recovery-key'), keyButtons(key),
    make('p', "Keep it somewhere private, such as a password manager. If you lose it and all your devices, nobody can recover your entries, including the person who invited you.", 'details'),
    form([...last.parts, error, go], async () => {
      if (go.disabled) return;
      if (last.input.value.trim().toUpperCase() !== key.slice(-4)) { error.textContent = "That doesn't match the end of your key."; last.input.focus(); return; }
      error.textContent = '';
      go.disabled = true;
      try {
        const cipher = await makeCipher(key, userId);
        if (!await saveKeyCheck(await cipher.sealCheck())) {
          remove('pendingKey');
          tell('This account already has a recovery key from another device.');
          keyStep(target, done);
          return;
        }
        store('recoveryKey', { userId, key });
        remove('pendingKey');
      } catch (problem) {
        error.textContent = explain(problem, '');
        go.disabled = false;
        return;
      }
      done();
    }));
}

function enterKey(target, check, done) {
  const { userId } = currentLogin();
  const typed = field('Recovery key', { id: 'recovery-key', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: false });
  const error = errorLine();
  const go = submitButton('Unlock my journal');
  target.replaceChildren(make('h2', 'Enter your recovery key'),
    make('p', "You saved this when you first logged in. If you can't find it, open Settings on a device that is already logged in and tap Show recovery key.", 'details'),
    form([...typed.parts, error, go], async () => {
      if (go.disabled) return;
      const key = await tidyRecoveryKey(typed.input.value);
      if (!key) { error.textContent = "That doesn't look right. Check for a missing or mistyped character."; typed.input.focus(); return; }
      go.disabled = true;
      if (!await (await makeCipher(key, userId)).opensCheck(check)) {
        error.textContent = "That key doesn't belong to this account.";
        go.disabled = false;
        return;
      }
      store('recoveryKey', { userId, key });
      done();
    }));
  if (target === card) target.append(logOutButton(), deleteButton());
}

function logOutButton() {
  return button('Log out', async () => {
    // Without a key, nothing here has been sent, so the journal must stay on the device.
    const locked = needsKey();
    if (!confirm(locked ? 'Log out? Your journal will stay on this device.'
      : "Log out? Your journal will be removed from this device but will stay in your account. You'll need your recovery key to log in again.")) return;
    clearTimeout(timer);
    if (!locked && !await syncNow()) { tell("Not logged out, because some entries might not be in your account yet."); return; }
    await signOut();
    if (!locked) clearJournal();
    location.reload();
  }, 'quiet wide');
}

// ---------- Deleting an account ----------

const deleteButton = () => button('Delete account', () => {
  card.replaceChildren(...deleteForm());
  card.querySelector('input').focus();
}, 'quiet danger wide');

function deleteForm() {
  const password = field('Your password', { id: 'delete-password', type: 'password', autocomplete: 'current-password' });
  const error = errorLine();
  const go = submitButton('Delete my account');
  go.classList.add('danger-button');
  return [make('h2', 'Delete account'),
    make('p', "This permanently deletes your account and every entry stored in it. It can't be undone."),
    make('p', 'Journals already on your devices will stay there, but will stop syncing.', 'details'),
    form([...password.parts, error, go], async () => {
      if (go.disabled) return;
      if (!password.input.value) { error.textContent = 'Enter your password.'; password.input.focus(); return; }
      error.textContent = '';
      go.disabled = true;
      clearTimeout(timer);
      try {
        // Wait for any sync to finish, so nothing is being sent while the account goes.
        await navigator.locks.request('mood-sync', () => deleteAccount(password.input.value));
      } catch (problem) {
        error.textContent = explain(problem, 'That password is not right.');
        go.disabled = false;
        return;
      }
      for (const name of ['sync', 'recoveryKey', 'pendingKey', 'keyLater']) remove(name);
      status = '';
      drawInto();
      tell('Account deleted. Your journal is still on this device.');
    }),
    button('Cancel', drawInto, 'quiet wide')];
}

function passwordForm(login) {
  // Hidden, but tells password managers which account to update.
  const account = Object.assign(make('input'), { type: 'text', autocomplete: 'username', value: login.email, hidden: true });
  const current = field('Current password', { id: 'current-password', type: 'password', autocomplete: 'current-password' });
  const next = field('New password', { id: 'new-password', type: 'password', autocomplete: 'new-password' });
  const again = field('New password again', { id: 'new-password-again', type: 'password', autocomplete: 'new-password' });
  const error = errorLine();
  const go = submitButton('Save new password');
  const attempt = async () => {
    if (go.disabled) return;
    const wrong = !current.input.value ? 'Enter your current password.'
      : next.input.value.length < SHORTEST ? `Use at least ${SHORTEST} characters. Three or four random words work well.`
      : next.input.value !== again.input.value ? "The two new passwords don't match." : '';
    error.textContent = wrong;
    if (wrong) return;
    go.disabled = true;
    try {
      await changePassword(current.input.value, next.input.value);
    } catch (problem) {
      error.textContent = explain(problem, 'Your current password is not right.');
      go.disabled = false;
      return;
    }
    drawInto();
    tell('Password changed.');
  };
  return [make('h2', 'Change password'),
    form([account, ...current.parts, ...next.parts, ...again.parts, error, go], attempt),
    button('Cancel', drawInto, 'quiet wide')];
}

function signedIn(login) {
  const line = make('p', status, 'details sync-status');
  line.setAttribute('role', 'status');
  return [make('h2', 'Sync between devices'), make('p', `Logged in as ${login.email}`), line,
    button('Sync now', syncNow, 'primary'),
    button('Change password', () => { card.replaceChildren(...passwordForm(login)); card.querySelector('#current-password').focus(); }, 'quiet wide'),
    button('Show recovery key', (event) => {
      event.target.replaceWith(make('p', myKey(login), 'recovery-key'), keyButtons(myKey(login)));
    }, 'quiet wide'),
    logOutButton(), deleteButton()];
}
