import { logout, sessionToken, SESSION_COOKIE } from '../../../../src/erp/auth.js';

export const dynamic = 'force-dynamic';

export function POST(req) {
  logout(sessionToken(req));
  const res = Response.json({ ok: true });
  res.headers.append('set-cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  return res;
}
