// 직원 로그인(세션 쿠키)과 실행기 토큰 인증.
// 비밀번호는 scrypt, 세션·실행기 토큰은 원문을 저장하지 않고 SHA-256 해시만 저장한다.

import crypto from 'node:crypto';
import { db, now } from './db.js';
import { HttpError } from './http.js';

export const SESSION_COOKIE = 'erp_session';
const SESSION_DAYS = 14;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 32);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export function verifyPassword(pw, stored) {
  const [alg, salt, key] = String(stored).split('$');
  if (alg !== 'scrypt' || !salt || !key) return false;
  const got = crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 32);
  const want = Buffer.from(key, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// ---------- 직원 세션 ----------

/** 이메일·비밀번호 확인 후 세션을 만든다. 돌려주는 token은 쿠키에만 넣는다. */
export function login(email, password) {
  const u = db().prepare('select * from users where email = ? and active = 1').get(String(email ?? '').trim().toLowerCase());
  // 사용자 유무와 관계없이 같은 시간이 걸리도록 비교는 항상 한다
  const ok = verifyPassword(String(password ?? ''), u?.password_hash ?? 'scrypt$00$00');
  if (!u || !ok) return null;
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400e3).toISOString();
  db().prepare('insert into sessions (token_hash, user_id, expires_at, created_at) values (?, ?, ?, ?)').run(sha256(token), u.id, expires, now());
  return { token, expires, user: publicUser(u) };
}

export function logout(token) {
  if (token) db().prepare('delete from sessions where token_hash = ?').run(sha256(token));
}

export function userFromSession(token) {
  if (!token) return null;
  const u = db()
    .prepare(
      `select u.* from sessions s join users u on u.id = s.user_id
       where s.token_hash = ? and s.expires_at > ? and u.active = 1`
    )
    .get(sha256(token), now());
  return u ? publicUser(u) : null;
}

export const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role });

const readCookie = (req, name) =>
  (req.headers.get('cookie') ?? '')
    .split(';')
    .map((s) => s.trim().split('='))
    .find(([k]) => k === name)?.[1];

/**
 * Route Handler용: 로그인한 직원을 돌려준다. 아니면 401.
 * 값을 바꾸는 요청은 다른 사이트에서 보낸 것이 아닌지 Origin도 확인한다(CSRF 방지).
 */
export function requireUser(req, { admin = false } = {}) {
  if (!['GET', 'HEAD'].includes(req.method)) {
    const origin = req.headers.get('origin');
    if (origin && new URL(origin).host !== req.headers.get('host')) throw new HttpError(403, '허용되지 않은 요청입니다.');
  }
  const user = userFromSession(readCookie(req, SESSION_COOKIE));
  if (!user) throw new HttpError(401, '로그인이 필요합니다.');
  if (admin && user.role !== 'admin') throw new HttpError(403, '관리자만 할 수 있습니다.');
  return user;
}

export const sessionToken = (req) => readCookie(req, SESSION_COOKIE);

// ---------- 실행기 토큰 ----------

/** 실행기 토큰을 새로 발급한다. 원문은 이때 한 번만 보여 준다. */
export function issueRunnerToken(userId, pcName) {
  const token = `rnr_${crypto.randomBytes(32).toString('base64url')}`;
  const r = db()
    .prepare('insert into runners (user_id, pc_name, api_token_hash, created_at) values (?, ?, ?, ?)')
    .run(userId, pcName, sha256(token), now());
  return { id: Number(r.lastInsertRowid), token };
}

/** Route Handler용: Authorization: Bearer <실행기 토큰> 확인. 폐기된 토큰은 거부. */
export function requireRunner(req) {
  const m = /^Bearer (\S+)$/.exec(req.headers.get('authorization') ?? '');
  const r = m && db().prepare('select * from runners where api_token_hash = ? and revoked_at is null').get(sha256(m[1]));
  if (!r) throw new HttpError(401, '실행기 토큰이 올바르지 않습니다.');
  return r;
}
