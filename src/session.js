// The sign-in is kept in an encrypted cookie in the visitor's own browser. The server stores nothing.
const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

async function keyFrom(secret) {
  if (!secret || secret.length < 32) throw new Error('SESSION_KEY must be at least 32 characters');
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode(secret)), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function seal(data, secret, purpose) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const box = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(purpose) }, await keyFrom(secret), enc.encode(JSON.stringify(data)));
  return `${b64(iv)}.${b64(box)}`;
}

export async function open(text, secret, purpose) {
  const key = await keyFrom(secret);
  try {
    const [iv, box] = text.split('.');
    return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv), additionalData: enc.encode(purpose) }, key, unb64(box))));
  } catch { return null; }
}

export const randomToken = () => b64(crypto.getRandomValues(new Uint8Array(24)));

export function readCookie(request, name) {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

export const cookie = (name, value, maxAge, secure) =>
  `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
