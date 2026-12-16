// 위하고 API 직접 호출 (로그인된 위하고 Chrome의 쿠키 사용)
//
// 서명 방식 (위하고 웹 스크립트와 동일)
//   key  = Base64(SHA256(wehago_s + timestamp))
//   sign = Base64(HmacSHA256(pathname + search + timestamp + transactionId, key))
//   헤더: Authorization: Bearer <AUTH_A_TOKEN>, timestamp, transaction-id, wehago-sign
//
// 토큰 값은 출력·저장하지 않는다.

import crypto from 'node:crypto';
import { chromium } from 'playwright';

const DEBUG_URL = 'http://127.0.0.1:9333';
const API = 'https://api.wehago.com';

/** 열려 있는 위하고 Chrome(npm run wehago:login 등으로 띄운 창)에 붙어 쿠키를 읽는다. */
export async function connectWehago() {
  const browser = await chromium.connectOverCDP(DEBUG_URL).catch(() => {
    throw new Error('위하고 Chrome 창이 열려 있지 않습니다. 위하고 창을 먼저 띄워 주세요.');
  });
  try {
    const s = await sessionFromContext(browser.contexts()[0]);
    // CDP 연결만 끊는다(창은 그대로)
    return { ...s, browser, close: () => browser.close() };
  } catch (e) {
    await browser.close();
    throw e;
  }
}

/** 이미 가진 Playwright context(웹 서버의 창 없는 Chrome 등)에서 로그인 쿠키를 읽는다. */
export async function sessionFromContext(context) {
  const cookies = await context.cookies('https://api.wehago.com');
  const get = (n) => cookies.find((c) => c.name === n)?.value;
  const token = get('AUTH_A_TOKEN');
  const wehagoS = get('wehago_s') ?? get('h_wehago_s');
  if (!token || !wehagoS) throw new Error('위하고 로그인이 필요합니다.');
  const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  return { token, wehagoS, cookieHeader, close: async () => {} };
}

/** 회사(수임처) 공통 파라미터 */
export function companyParams({ cno, ccode, userId, gisu, ymInsa, cnoTaxnum }, wehagoS) {
  return {
    cno: String(cno),
    ccode,
    user_id: userId,
    gisu: String(gisu),
    ym_insa: String(ymInsa),
    cno_taxnum: String(cnoTaxnum),
    wehago_s: wehagoS,
    oldview: '0',
    locale: 'ko',
    menu_type: '0',
  };
}

function sign(urlPathAndSearch, wehagoS) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const transactionId = crypto.randomUUID().replace(/-/g, '');
  const key = crypto.createHash('sha256').update(wehagoS + timestamp).digest('base64');
  const sig = crypto.createHmac('sha256', key).update(urlPathAndSearch + timestamp + transactionId).digest('base64');
  return { timestamp, transactionId, sig };
}

/**
 * method: GET | POST | PUT | DELETE
 * path: /smarta/saac0105/6/ 등
 * params: 본문(POST/PUT) 또는 쿼리(GET)로 보낼 값. 회사 공통 파라미터와 timestamp는 자동으로 붙는다.
 */
export async function call(session, company, method, path, params = {}) {
  const { token, wehagoS, cookieHeader } = session;
  const all = { ...params, ...companyParams(company, wehagoS) };
  let url = new URL(API + path);
  let body;
  const { timestamp, transactionId, sig } = (() => {
    if (method === 'GET') {
      const t = String(Math.floor(Date.now() / 1000));
      for (const [k, v] of Object.entries({ timestamp: t, ...all })) url.searchParams.set(k, v);
      return sign(url.pathname + url.search, wehagoS);
    }
    body = new URLSearchParams({ ...all, timestamp: String(Math.floor(Date.now() / 1000)) }).toString();
    return sign(url.pathname + url.search, wehagoS);
  })();

  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      timestamp,
      'transaction-id': transactionId,
      'wehago-sign': sig,
      cno: String(company.cno),
      'client-id': 'smarta',
      'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
      cookie: cookieHeader,
      origin: 'https://smarta.wehago.com',
      referer: 'https://smarta.wehago.com/',
    },
    body,
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  if (!res.ok) throw new Error(`${method} ${path} → HTTP ${res.status} ${text.slice(0, 200)}`);
  return json ?? text;
}
