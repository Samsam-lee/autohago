import { handle } from '../../_json.js';
import { body, HttpError } from '../../../../src/erp/http.js';
import { login, SESSION_COOKIE } from '../../../../src/erp/auth.js';
import { audit } from '../../../../src/erp/repo.js';

export const dynamic = 'force-dynamic';

export async function POST(req) {
  let s = null;
  const res = await handle('POST /api/auth/login', async () => {
    const b = await body(req);
    s = login(b.email, b.password);
    if (!s) throw new HttpError(401, '아이디 또는 비밀번호가 맞지 않습니다.');
    audit(s.user.id, 'auth.login');
    return [200, { user: s.user }];
  });
  if (s) {
    const secure = new URL(req.url).protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';
    res.headers.append(
      'set-cookie',
      `${SESSION_COOKIE}=${s.token}; Path=/; HttpOnly; SameSite=Lax; Expires=${new Date(s.expires).toUTCString()}${secure ? '; Secure' : ''}`
    );
  }
  return res;
}
