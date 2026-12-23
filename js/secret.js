// SECRET: locks entries before they leave this device, and unlocks them when they arrive.
// The scrambling itself is AES-GCM, done by the browser. Never invent your own encryption.

const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O or U, which are easy to misread
const RANDOM_LETTERS = 26; // 130 bits: far too many combinations to guess
const CHECK_LETTERS = 2;

const toBytes = (text) => new TextEncoder().encode(text);
const toText = (bytes) => new TextDecoder().decode(bytes);
const toBase64 = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

// ---------- Recovery keys ----------

// Two extra letters, worked out from the others, let the app spot typing mistakes.
async function checkLetters(letters) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', toBytes(letters)));
  return LETTERS[hash[0] % 32] + LETTERS[hash[1] % 32];
}

const inGroups = (letters) => letters.match(/.{4}/g).join('-');

export async function makeRecoveryKey() {
  const random = crypto.getRandomValues(new Uint8Array(RANDOM_LETTERS));
  const letters = [...random].map((n) => LETTERS[n % 32]).join('');
  return inGroups(letters + await checkLetters(letters));
}

// Forgives spaces, dashes and lower case. Returns null if there's a typing mistake.
export async function tidyRecoveryKey(typed) {
  const letters = typed.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (letters.length !== RANDOM_LETTERS + CHECK_LETTERS || [...letters].some((l) => !LETTERS.includes(l))) return null;
  const main = letters.slice(0, RANDOM_LETTERS);
  return letters.slice(RANDOM_LETTERS) === await checkLetters(main) ? inGroups(letters) : null;
}

// ---------- Locking and unlocking ----------

export async function makeCipher(recoveryKey, userId) {
  const master = await crypto.subtle.importKey('raw', toBytes(recoveryKey.replaceAll('-', '')), 'HKDF', false, ['deriveKey']);
  const derive = (purpose, type, uses) => crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: toBytes(userId), info: toBytes(`mood-journal ${purpose} v1`) }, master, type, false, uses);
  const entryKey = await derive('entries', { name: 'AES-GCM', length: 256 }, ['encrypt', 'decrypt']);
  const idKey = await derive('ids', { name: 'HMAC', hash: 'SHA-256', length: 256 }, ['sign']);

  // The label ties each locked item to its owner and place, so items can't be swapped around.
  const label = (kind, cloudId) => toBytes(`${userId}|${kind}|${cloudId}`);

  async function lock(kind, cloudId, text) {
    const plain = toBytes(text);
    // Pad with spaces so the size gives away less about how much you wrote.
    const padded = new Uint8Array(Math.ceil(plain.length / 512) * 512).fill(32);
    padded.set(plain);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const locked = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: label(kind, cloudId) }, entryKey, padded));
    const both = new Uint8Array(12 + locked.length);
    both.set(iv);
    both.set(locked, 12);
    return `v1.${toBase64(both)}`;
  }

  // Throws an error if the key is wrong or anything has been tampered with.
  async function unlock(kind, cloudId, payload) {
    if (!payload?.startsWith('v1.')) throw new Error('Not encrypted');
    const both = fromBase64(payload.slice(3));
    return toText(await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: both.subarray(0, 12), additionalData: label(kind, cloudId) }, entryKey, both.subarray(12)));
  }

  // Real IDs contain the time you wrote the entry, so the cloud only sees a disguised one.
  async function disguise(kind, id) {
    return toBase64(new Uint8Array(await crypto.subtle.sign('HMAC', idKey, toBytes(`${kind}|${id}`))));
  }

  return {
    // text is null for a deleted item, so the cloud can't even tell what was deleted.
    async seal({ kind, id, text }) {
      const cloudId = await disguise(kind, id);
      return { kind, id: cloudId, payload: await lock(kind, cloudId, JSON.stringify({ id, text })) };
    },
    async open(row) {
      const { id, text } = JSON.parse(await unlock(row.kind, row.id, row.payload));
      if (await disguise(row.kind, id) !== row.id) throw new Error('Damaged item');
      return { kind: row.kind, id, text, version: row.version };
    },
    // A locked "hello" kept in the cloud. If a key can open it, it's the right key.
    sealCheck: () => lock('keycheck', 'main', 'hello'),
    opensCheck: (payload) => unlock('keycheck', 'main', payload).then(() => true, () => false),
  };
}
