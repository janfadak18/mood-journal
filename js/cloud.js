// CLOUD: every conversation with Supabase happens in this file.
import { load, store, remove } from './storage.js';

// Both of these are meant to be public. The database rules protect the data, not this key.
const ADDRESS = 'https://jwlnysasqhuqlpnvlcup.supabase.co';
const PUBLISHABLE_KEY = 'sb_publishable_KvqMOgayUmWeWOZDxdYgUg_RBQLiZUW';

export class CloudError extends Error {
  constructor(status, code) { super(`Cloud problem: ${status} ${code ?? ''}`); this.status = status; this.code = code; }
}

async function ask(path, { method = 'POST', body, token } = {}) {
  const response = await fetch(ADDRESS + path, {
    method,
    headers: { apikey: PUBLISHABLE_KEY, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not a normal answer; the status says enough */ }
  if (!response.ok) throw new CloudError(response.status, data?.error_code ?? data?.code);
  return data;
}

// ---------- Login ----------

export const currentLogin = () => load('login', null);

function keepLogin(data) {
  const login = {
    access: data.access_token, refresh: data.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000, userId: data.user.id, email: data.user.email,
  };
  store('login', login);
  return login;
}

const checkPassword = (email, password) => ask('/auth/v1/token?grant_type=password', { body: { email, password } });

export async function logIn(email, password, allowed) {
  const data = await checkPassword(email, password);
  allowed(data.user.id); // stops here if this device holds someone else's journal
  return keepLogin(data);
}

// Checks the current password first, so someone holding your unlocked phone can't change it.
export async function changePassword(current, next) {
  const login = keepLogin(await checkPassword(currentLogin().email, current));
  await ask('/auth/v1/user', { method: 'PUT', body: { password: next, current_password: current }, token: login.access });
}

// Asks for the password again, because this can't be undone.
export async function deleteAccount(password) {
  const login = keepLogin(await checkPassword(currentLogin().email, password));
  await ask('/rest/v1/rpc/delete_my_account', { body: {}, token: login.access });
  remove('login');
}

// Logins last about an hour, then get swapped for a fresh one. The lock stops
// two open tabs from both trying to swap the same one.
const accessToken = () => navigator.locks.request('mood-login', async () => {
  const login = currentLogin();
  if (!login) throw new CloudError(401, 'signed_out');
  if (login.expiresAt - 60000 > Date.now()) return login.access;
  try {
    return keepLogin(await ask('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: login.refresh } })).access;
  } catch (error) {
    if (error instanceof CloudError && [400, 401, 403].includes(error.status)) {
      remove('login');
      throw new CloudError(401, 'signed_out');
    }
    throw error;
  }
});

export async function signOut() {
  try { await ask('/auth/v1/logout?scope=local', { token: await accessToken() }); } catch { /* it expires by itself */ }
  remove('login');
}

// ---------- Journal data ----------

export async function pull(after) {
  const rows = [];
  for (;;) {
    const page = await ask(`/rest/v1/items?select=kind,id,payload,version&kind=neq.keycheck&version=gt.${after}&order=version.asc&limit=500`,
      { method: 'GET', token: await accessToken() });
    if (!page.length) return rows;
    rows.push(...page);
    after = page.at(-1).version;
  }
}

// The locked "hello" that proves a recovery key is right, or null if this account has none yet.
export async function getKeyCheck() {
  const rows = await ask('/rest/v1/items?select=payload&kind=eq.keycheck&id=eq.main', { method: 'GET', token: await accessToken() });
  return rows[0]?.payload ?? null;
}

// Returns false if another device set up a key first.
export const saveKeyCheck = async (payload) => (await push([{ kind: 'keycheck', id: 'main', payload, base: 0 }])).length === 1;

export const push = async (changes) => ask('/rest/v1/rpc/save_items', { body: { changes }, token: await accessToken() });
