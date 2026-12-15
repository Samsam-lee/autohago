// 위하고 자동 로그인: 아이디·비밀번호 입력 → 메일 2차인증(Gmail에서 인증번호 읽기) → 쿠키 저장.
// 필요한 .env 값: WEHAGO_ID, WEHAGO_PW, GMAIL_USER, GMAIL_APP_PASSWORD
// 2차인증 화면은 위하고가 바꿀 수 있어 버튼 문구로 찾는다. 실패하면 logs/에 화면과 요소 목록을 남긴다.

import fs from 'node:fs';
import path from 'node:path';
import { WEHAGO_URL, LOG_DIR, saveState } from './wehago-browser.js';
import { waitForWehagoCode } from './gmail-code.js';

export const hasAutoLoginConfig = () =>
  Boolean(process.env.WEHAGO_ID && process.env.WEHAGO_PW && process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);

const isMain = (page) => page.url().includes('#/main');

/** 화면에 보이는 요소 중 문구가 맞는 첫 번째 것을 누른다. 눌렀으면 true. */
async function clickText(page, pattern, selector = 'button, a, label, [role="button"], li, span') {
  const loc = page.locator(selector).filter({ hasText: pattern });
  const n = await loc.count();
  for (let i = 0; i < n; i++) {
    const el = loc.nth(i);
    if (await el.isVisible().catch(() => false)) {
      await el.click().catch(() => {});
      return true;
    }
  }
  return false;
}

/** 실패 원인 확인용: 스크린샷과 보이는 입력칸·버튼 목록을 logs/에 남긴다. */
async function dump(page, step) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const base = path.join(LOG_DIR, `wehago-autologin-${step}`);
  await page.screenshot({ path: `${base}.png` }).catch(() => {});
  const els = await page
    .$$eval('input, button, a, label', (nodes) =>
      nodes
        .filter((e) => e.offsetParent)
        .map((e) => ({ tag: e.tagName, type: e.type, id: e.id, ph: e.placeholder, text: (e.innerText || '').trim().slice(0, 40) }))
    )
    .catch(() => []);
  fs.writeFileSync(`${base}.json`, JSON.stringify({ url: page.url(), els }, null, 1));
  return `${base}.png`;
}

async function waitUntil(page, check, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return true;
    await page.waitForTimeout(500);
  }
  return false;
}

/** 비밀번호 칸이 아닌, 보이는 인증번호 입력칸 */
async function findCodeInput(page) {
  const loc = page.locator('input:not([type="password"]):not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not(#inputId)');
  const n = await loc.count();
  for (let i = 0; i < n; i++) {
    const el = loc.nth(i);
    if (await el.isVisible().catch(() => false)) return el;
  }
  return null;
}

/**
 * 주어진 Playwright 페이지에서 위하고에 로그인한다.
 * @returns {Promise<{ ok: boolean, message: string, screenshot?: string }>}
 */
export async function autoLogin(page, log = console.log) {
  if (!hasAutoLoginConfig()) return { ok: false, message: '.env에 WEHAGO_ID, WEHAGO_PW, GMAIL_USER, GMAIL_APP_PASSWORD를 적어야 합니다.' };

  await page.goto(`${WEHAGO_URL}#/login`, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(2000);
  if (isMain(page)) {
    await saveState(page.context());
    return { ok: true, message: '이미 로그인되어 있습니다.' };
  }

  // 1) 아이디·비밀번호
  log('아이디·비밀번호 입력');
  const id = page.locator('#inputId');
  if (!(await id.isVisible().catch(() => false))) return { ok: false, message: '로그인 화면을 찾지 못했습니다.', screenshot: await dump(page, '1-no-login-form') };
  await id.fill(process.env.WEHAGO_ID);
  await page.locator('#inputPw').fill(process.env.WEHAGO_PW);
  await page.locator('#inputPw').press('Enter');

  // 2) 메인으로 가거나 2차인증 화면이 뜰 때까지
  const moved = await waitUntil(
    page,
    async () => isMain(page) || !(await page.locator('#inputPw').isVisible().catch(() => false)),
    30000
  );
  if (!moved) return { ok: false, message: '로그인 후 다음 화면으로 넘어가지 않습니다. 아이디·비밀번호를 확인하세요.', screenshot: await dump(page, '2-after-password') };

  if (!isMain(page)) {
    // 3) 2차인증: 메일 선택 → 인증번호 전송 → Gmail에서 번호 읽기 → 입력 → 확인
    log('2차인증(메일) 진행');
    await page.waitForTimeout(1500);
    await clickText(page, /이메일|메일/);
    await page.waitForTimeout(800);
    const sentAt = new Date();
    const sent = await clickText(page, /인증\s*(번호|코드)?\s*(전송|발송|받기|요청)|^\s*(전송|발송)\s*$/, 'button, a, [role="button"]');
    if (!sent) log('인증번호 전송 버튼을 찾지 못함 — 화면에 들어가자마자 메일이 발송되는 방식으로 보고 계속 진행');

    let code;
    try {
      code = await waitForWehagoCode({ since: sentAt });
    } catch (e) {
      return { ok: false, message: e.message, screenshot: await dump(page, '3-no-mail') };
    }
    log('인증번호 수신');

    const input = await findCodeInput(page);
    if (!input) return { ok: false, message: '인증번호 입력칸을 찾지 못했습니다.', screenshot: await dump(page, '4-no-code-input') };
    await input.fill(code);
    const confirmed = await clickText(page, /^\s*(확인|인증|인증하기|로그인)\s*$/, 'button, a, [role="button"]');
    if (!confirmed) await input.press('Enter');

    // 기기 등록/안내 창이 뜨면 확인을 눌러 넘긴다
    const done = await waitUntil(
      page,
      async () => {
        if (isMain(page)) return true;
        await clickText(page, /^\s*(확인|다음|등록)\s*$/, 'button');
        return false;
      },
      40000
    );
    if (!done) return { ok: false, message: '2차인증 후 메인 화면으로 가지 않았습니다.', screenshot: await dump(page, '5-after-code') };
  }

  // 4) 쿠키가 다 붙을 시간을 준 뒤 저장
  await page.waitForTimeout(8000);
  const saved = await saveState(page.context());
  return saved ? { ok: true, message: '자동 로그인 완료' } : { ok: false, message: '메인 화면은 떴지만 로그인 쿠키를 찾지 못했습니다.', screenshot: await dump(page, '6-no-token') };
}
