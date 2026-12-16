// 위하고 브라우저(창 없는 Chrome) 하나를 재사용하는 서버 측 상태.
// Next.js 개발 모드는 파일을 다시 불러올 때 모듈을 새로 만들므로, 상태는 globalThis에 둔다.

import fs from 'node:fs';
import path from 'node:path';
import { openWehago, launchVisible, WEHAGO_URL } from '../wehago-browser.js';
import { fetchClients } from '../wehago-clients.js';
import { autoLogin, hasAutoLoginConfig } from '../wehago-autologin.js';
import { sessionFromContext } from '../wehago-api.js';
import { runCardPurchaseSlip, readCompanyConf } from '../vat-card-purchase.js';

// 프로젝트 루트의 .env (위하고·Gmail 자동 로그인 정보). Next는 .env를 자동으로 읽지만 직접 실행 경로도 대비한다.
const envPath = path.join(process.cwd(), '.env');
if (fs.existsSync(envPath) && !process.env.__AUTOHAGO_ENV) {
  process.loadEnvFile(envPath);
  process.env.__AUTOHAGO_ENV = '1';
}

const IDLE_CLOSE_MS = 10 * 60 * 1000;

// 위하고에서 할 작업 목록
export const TASKS = [
  { id: 'slip', name: '전표처리', ready: true },
  { id: 'vat-return', name: '부가세신고서작성', ready: false },
  { id: 'tax-adjust', name: '세무조정', ready: false },
];

// 수임처별 전표처리 설정(분류 규칙·위하고 회사 파라미터). 수임처 실데이터라 git 제외 폴더에 둔다.
// 파일: profile/companies/<수임처 code>.json
export const COMPANY_DIR = path.join(process.cwd(), 'profile', 'companies');

/** 선택한 수임처들의 전표처리(현재: 신용카드 매입). 수임처마다 결과 문장을 돌려준다. */
export async function runSlipTask(codes) {
  const results = [];
  for (const code of codes) {
    const file = path.join(COMPANY_DIR, `${code}.json`);
    if (!fs.existsSync(file)) {
      results.push({ code, ok: false, message: '전표처리 설정이 없습니다' });
      continue;
    }
    const conf = readCompanyConf(file);
    const name = conf.name ?? code;
    try {
      const r = await withBrowser(async (page) => {
        const session = await sessionFromContext(page.context());
        return runCardPurchaseSlip(session, conf, (m) => console.log(`  [${name}] ${m}`));
      });
      const left = r.unknown.length ? `, 확인 필요 ${r.unknown.length}건 남음` : '';
      results.push({ code, ok: true, message: `${name}: 신용카드 매입 ${r.slipped}건 전표처리${left}`, unknown: r.unknown });
    } catch (e) {
      results.push({ code, ok: false, message: `${name}: ${e.message}` });
    }
  }
  return results;
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const S = (globalThis.__autohago ??= {
  session: null, // { page, close }
  idleTimer: null,
  windowOpen: null, // 사람이 보는 위하고 창: null | 'login' | 'wehago'
  queue: Promise.resolve(), // 브라우저 작업은 한 번에 하나씩
  clientsCache: null, // { loggedIn, total, clients, fetchedAt }
  exitHooked: false,
});

export const getWindowOpen = () => S.windowOpen;

function withBrowser(fn) {
  const run = S.queue.then(async () => {
    if (S.windowOpen) throw new HttpError(409, '위하고 창이 열려 있습니다. 창을 닫으면 목록을 다시 불러올 수 있습니다.');
    if (!S.session) S.session = await openWehago({ headless: true });
    clearTimeout(S.idleTimer);
    S.idleTimer = setTimeout(() => enqueueClose(), IDLE_CLOSE_MS);
    return fn(S.session.page);
  });
  S.queue = run.catch(() => {});
  return run;
}

async function closeSession() {
  clearTimeout(S.idleTimer);
  if (S.session) {
    const s = S.session;
    S.session = null;
    await s.close().catch(() => {});
  }
}

function enqueueClose() {
  S.queue = S.queue.then(closeSession).catch(() => {});
  return S.queue;
}

if (!S.exitHooked) {
  S.exitHooked = true;
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.once(sig, async () => {
      await closeSession();
      process.exit(0);
    });
  }
}

export async function loadClients(force = false) {
  if (S.clientsCache && !force) return S.clientsCache;
  let result = await withBrowser((page) => fetchClients(page));
  // 로그인이 풀려 있으면 .env 정보로 자동 로그인을 한 번 시도한다
  if (!result.loggedIn && hasAutoLoginConfig()) {
    console.log('위하고 로그인 필요 → 자동 로그인 시도');
    const login = await withBrowser((page) => autoLogin(page, (m) => console.log(`  자동 로그인: ${m}`)));
    console.log(`  자동 로그인 결과: ${login.message}${login.screenshot ? ` (${login.screenshot})` : ''}`);
    if (login.ok) result = await withBrowser((page) => fetchClients(page));
    else result = { ...result, autoLoginError: login.message };
  }
  const data = { ...result, fetchedAt: new Date().toISOString() };
  S.clientsCache = result.loggedIn ? data : null;
  return data;
}

/** 사람이 보는 위하고 창을 연다. 같은 프로필을 쓰므로 창 없는 Chrome은 먼저 닫는다. */
export async function startVisible(kind) {
  if (S.windowOpen) return false;
  S.windowOpen = kind;
  await enqueueClose();
  if (kind === 'login') S.clientsCache = null;
  launchVisible(kind === 'login' ? WEHAGO_URL : `${WEHAGO_URL}#/main`)
    .catch((e) => console.error('위하고 창 오류:', e.message))
    .finally(() => {
      S.windowOpen = null;
    });
  return true;
}
