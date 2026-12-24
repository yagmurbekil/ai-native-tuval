// Yerel hesaplar, oturum ve kullanıcı başına tuval kaydı (localStorage).
import { normalizeSpec } from './shared/spec.js';

const USERS = 'tuval:users';
const SESSION = 'tuval:session';
const boardKey = (user) => `tuval:board:${user}`;
const apiKey = (user) => `tuval:key:${user}`;

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function hashPassword(password, salt) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 200_000 }, key, 256,
  ));
}

const cleanName = (name) => {
  const n = name.trim().toLocaleLowerCase('tr');
  if (!/^[\p{L}\d][\p{L}\d._-]{1,23}$/u.test(n)) throw new Error('Kullanıcı adı 2–24 harf ya da rakamdan oluşmalı.');
  return n;
};

export async function register(name, password) {
  const user = cleanName(name);
  const users = read(USERS, {});
  if (Object.hasOwn(users, user)) throw new Error('Bu kullanıcı adı alınmış. Giriş yapmayı dene.');
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  users[user] = { salt, hash: await hashPassword(password, salt) };
  localStorage.setItem(USERS, JSON.stringify(users));
  localStorage.setItem(SESSION, JSON.stringify(user));
  return user;
}

export async function login(name, password) {
  const user = cleanName(name);
  const users = read(USERS, {});
  const found = Object.hasOwn(users, user) ? users[user] : null;
  if (!found || found.hash !== await hashPassword(password, found.salt)) {
    throw new Error('Kullanıcı adı ya da parola yanlış. Hesabın yoksa yeni hesap oluştur.');
  }
  localStorage.setItem(SESSION, JSON.stringify(user));
  return user;
}

export function currentUser() {
  const user = read(SESSION, null);
  return typeof user === 'string' && Object.hasOwn(read(USERS, {}), user) ? user : null;
}

export const logout = () => localStorage.removeItem(SESSION);

/** Bozuk kayıtlar tek tek atlanır; biri yüzünden bütün tuval kaybolmaz. */
export function loadBoard(user) {
  const saved = read(boardKey(user), []);
  if (!Array.isArray(saved)) return [];
  return saved.flatMap((b) => {
    try {
      return [{ id: String(b.id), x: b.x, y: b.y, w: b.w, h: b.h, spec: normalizeSpec(b.spec), state: b.state ?? {} }];
    } catch { return []; }
  });
}

export const saveBoard = (user, boxes) => localStorage.setItem(boardKey(user), JSON.stringify(boxes));
export const getApiKey = (user) => localStorage.getItem(apiKey(user)) ?? '';
export const setApiKey = (user, key) => (key ? localStorage.setItem(apiKey(user), key) : localStorage.removeItem(apiKey(user)));
