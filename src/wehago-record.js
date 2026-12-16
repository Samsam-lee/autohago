// 위하고 작업 녹화: 사람이 위하고에서 하는 작업을 그대로 기록해 자동화 재료로 쓴다.
//
// 기록하는 것 (logs/record-날짜시각/ 아래)
// - events.jsonl : 클릭·입력·키·화면 이동·메모·API 요청을 시간순으로 한 줄씩
// - shots/       : 클릭할 때마다 찍은 스크린샷
// - net/         : 위하고 API 요청 본문·응답 본문(JSON)
//
// 사용법
// - npm run wehago:record 실행 → 위하고 창이 뜨면 평소처럼 작업
// - Ctrl+Shift+M : 지금 하는 일에 대한 메모 남기기 (예: "카드 불공제 처리 시작")
// - 끝내려면 위하고 Chrome 창을 닫거나, 이 터미널에서 Ctrl+C (Ctrl+C는 창을 닫지 않음)
//
// 비밀번호 입력값과 요청 안의 비밀번호·토큰 항목은 가려서 저장한다.
// 기록에는 수임처 실데이터가 들어가므로 logs/ (git 제외) 밖으로 옮기지 않는다.

import path from 'node:path';
import fs from 'node:fs';
import { openWehago, saveState, WEHAGO_URL, LOG_DIR } from './wehago-browser.js';

const stamp = new Date().toLocaleString('sv-SE', { hour12: false }).replace(/[-: ]/g, '').replace(/^(\d{8})/, '$1-');
const OUT = path.join(LOG_DIR, `record-${stamp}`);
fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'net'), { recursive: true });

const started = Date.now();
const eventsFile = fs.createWriteStream(path.join(OUT, 'events.jsonl'), { flags: 'a' });
let seq = 0;
function log(type, data) {
  seq += 1;
  const ev = { seq, t: ((Date.now() - started) / 1000).toFixed(1), at: new Date().toISOString(), type, ...data };
  eventsFile.write(JSON.stringify(ev) + '\n');
  return seq;
}

// ---- 민감정보 가리기 ----
const SECRET_KEY = /pass|pwd|passwd|secret|token|auth|otp|cert|jumin|resident|wehago_s|session/i;
function redactJson(v) {
  if (Array.isArray(v)) return v.map(redactJson);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET_KEY.test(k) ? '***' : redactJson(x)]));
  }
  return v;
}
function redactBody(text) {
  if (!text) return text;
  try {
    return JSON.stringify(redactJson(JSON.parse(text)), null, 1);
  } catch {
    // form 인코딩: key=value&...
    if (/^[^{\[<\s][^\s]*=/.test(text)) {
      return text
        .split('&')
        .map((kv) => {
          const [k] = kv.split('=');
          return SECRET_KEY.test(decodeURIComponent(k)) ? `${k}=***` : kv;
        })
        .join('&');
    }
    return text;
  }
}
const redactUrl = (u) => u.replace(/([?&][^=&]*(?:pass|pwd|token|auth|wehago_s|session)[^=&]*=)[^&]*/gi, '$1***');

// ---- 페이지 안에 심는 스크립트: 클릭·입력·키·메모를 window.__rec 으로 보낸다 ----
const PAGE_SCRIPT = `(() => {
  if (window.__recInstalled) return;
  window.__recInstalled = true;
  const send = (type, data) => { try { window.__rec(type, data); } catch {} };
  const txt = (s) => (s || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
  function cssPath(el) {
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && parts.length < 6; n = n.parentElement) {
      let p = n.tagName.toLowerCase();
      if (n.id) { parts.unshift(p + '#' + n.id); break; }
      const cls = [...n.classList].filter((c) => !/^(on|active|hover|focus|selected)$/i.test(c)).slice(0, 2);
      if (cls.length) p += '.' + cls.join('.');
      parts.unshift(p);
    }
    return parts.join(' > ');
  }
  function describe(el) {
    if (!el || el.nodeType !== 1) return null;
    const clickable = el.closest('button,a,[role=button],[role=tab],[role=menuitem],[role=row],[role=gridcell],li,td,label,input,select') || el;
    const r = clickable.getBoundingClientRect();
    return {
      tag: clickable.tagName.toLowerCase(),
      text: txt(clickable.innerText || clickable.value || clickable.getAttribute('aria-label') || clickable.title),
      id: clickable.id || undefined,
      name: clickable.getAttribute('name') || undefined,
      role: clickable.getAttribute('role') || undefined,
      title: clickable.title || undefined,
      placeholder: clickable.getAttribute('placeholder') || undefined,
      type: clickable.getAttribute('type') || undefined,
      css: cssPath(clickable),
      box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
    };
  }
  const isSecret = (el) => el && (el.type === 'password' || /pass|pwd|jumin|resident/i.test((el.name || '') + (el.id || '')));
  document.addEventListener('click', (e) => send('click', { el: describe(e.target), x: e.clientX, y: e.clientY }), true);
  document.addEventListener('dblclick', (e) => send('dblclick', { el: describe(e.target) }), true);
  document.addEventListener('change', (e) => {
    const el = e.target;
    let value = el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value;
    if (el.tagName === 'SELECT') value = txt(el.options[el.selectedIndex]?.text) + ' (' + el.value + ')';
    send('input', { el: describe(el), value: isSecret(el) ? '***' : String(value).slice(0, 200) });
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && (e.key === 'M' || e.key === 'm')) {
      e.preventDefault();
      const memo = prompt('녹화 메모 (지금 하는 일, 판단 이유 등)');
      if (memo) send('memo', { text: memo });
      return;
    }
    const special = ['Enter', 'Tab', 'Escape', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12', 'Delete'];
    if (special.includes(e.key) || e.ctrlKey || e.altKey) {
      if (['Control', 'Shift', 'Alt'].includes(e.key)) return;
      const combo = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.key].filter(Boolean).join('+');
      send('key', { key: combo, el: describe(e.target) });
    }
  }, true);
})();`;

// ---- 시작 ----
const { context, page, browser } = await openWehago({ headless: false });

let shotBusy = false;
async function shot(p, n) {
  if (shotBusy || p.isClosed()) return null;
  shotBusy = true;
  try {
    await p.waitForTimeout(600); // 클릭 결과가 화면에 그려질 시간
    const file = `shots/${String(n).padStart(4, '0')}.png`;
    await p.screenshot({ path: path.join(OUT, file) });
    return file;
  } catch {
    return null;
  } finally {
    shotBusy = false;
  }
}

const pageIds = new WeakMap();
let pageCount = 0;
const pageId = (p) => {
  if (!pageIds.has(p)) pageIds.set(p, ++pageCount);
  return pageIds.get(p);
};

await context.exposeBinding('__rec', async ({ page: p, frame }, type, data) => {
  const where = { tab: pageId(p), url: frame.url() };
  const n = log(type, { ...where, ...data });
  if (type === 'click' || type === 'dblclick') {
    const file = await shot(p, n);
    if (file) log('shot', { of: n, file });
  }
  if (type === 'memo') console.log(`  메모: ${data.text}`);
});
await context.addInitScript(PAGE_SCRIPT);

let netCount = 0;
const IS_API = (req) => ['xhr', 'fetch'].includes(req.resourceType()) && /wehago|douzone/i.test(new URL(req.url()).hostname);

function watchPage(p) {
  const tab = pageId(p);
  log('tab-open', { tab, url: p.url() });
  // 새 탭(window.open)에는 addInitScript가 빠지는 경우가 있어 로드될 때마다 직접 심는다(중복 설치는 스크립트가 막음)
  const inject = (f) => f.evaluate(PAGE_SCRIPT).catch(() => {});
  p.on('framenavigated', (f) => {
    if (f === p.mainFrame()) log('navigate', { tab, url: f.url() });
    inject(f);
  });
  p.on('domcontentloaded', () => p.frames().forEach(inject));
  p.on('load', () => p.frames().forEach(inject));
  p.frames().forEach(inject);
  p.on('close', () => log('tab-close', { tab }));
  p.on('dialog', (d) => log('dialog', { tab, kind: d.type(), message: d.message() })); // 처리는 사람이 직접
  p.on('response', async (res) => {
    const req = res.request();
    if (!IS_API(req)) return;
    const n = ++netCount;
    const base = `net/${String(n).padStart(5, '0')}`;
    const reqBody = redactBody(req.postData());
    let resBody = null;
    try {
      const buf = await res.body();
      resBody = buf.length > 2_000_000 ? `(응답 ${buf.length} bytes, 생략)` : redactBody(buf.toString('utf8'));
    } catch {
      // 리다이렉트 등 본문 없음
    }
    if (reqBody) fs.writeFileSync(path.join(OUT, `${base}-req.txt`), reqBody);
    if (resBody) fs.writeFileSync(path.join(OUT, `${base}-res.txt`), resBody);
    log('api', {
      tab,
      n,
      method: req.method(),
      url: redactUrl(req.url()),
      status: res.status(),
      req: reqBody ? `${base}-req.txt` : undefined,
      res: resBody ? `${base}-res.txt` : undefined,
    });
  });
}

context.pages().forEach(watchPage);
context.on('page', watchPage);

if (!/wehago\.com/.test(page.url())) await page.goto(WEHAGO_URL).catch(() => {});

console.log(`녹화 중입니다. 기록 폴더: ${OUT}`);
console.log('- 위하고에서 평소처럼 작업하세요.');
console.log('- Ctrl+Shift+M: 메모 남기기 (지금 하는 일, 판단 이유)');
console.log('- 끝내려면 위하고 창을 닫거나 여기서 Ctrl+C');

// ---- 종료 ----
let finished = false;
async function finish(reason) {
  if (finished) return;
  finished = true;
  log('end', { reason });
  eventsFile.end();
  // 녹화만 끝내고 위하고 창은 그대로 둔다(로그인 쿠키만 저장 후 연결 해제)
  await saveState(context);
  await browser.close().catch(() => {});
  const counts = {};
  for (const line of fs.readFileSync(path.join(OUT, 'events.jsonl'), 'utf8').split('\n').filter(Boolean)) {
    const { type } = JSON.parse(line);
    counts[type] = (counts[type] ?? 0) + 1;
  }
  console.log(`\n녹화 끝 (${reason}). ${((Date.now() - started) / 60000).toFixed(1)}분`);
  console.log(`클릭 ${counts.click ?? 0} · 입력 ${counts.input ?? 0} · 메모 ${counts.memo ?? 0} · API ${counts.api ?? 0}`);
  console.log(`기록 폴더: ${OUT}`);
  process.exit(0);
}
browser.on('disconnected', () => finish('창 닫힘'));
process.on('SIGINT', () => finish('Ctrl+C'));
