// 직원 PC 실행기: ERP 서버에서 내게 배정된 작업을 가져와 이 PC의 위하고로 실행하고 결과를 보고한다.
//
//   npm run runner           계속 실행 (작업이 없으면 15초마다 확인)
//   npm run runner -- --once 작업 하나만 처리하고 끝냄
//
// .env
//   RUNNER_SERVER=https://erp.회사도메인.com   (기본: http://127.0.0.1:4310)
//   RUNNER_TOKEN=rnr_...                        ERP 화면 [실행기]에서 발급
//
// 서버로 보내는 것: 작업 상태, 진행 로그, 결과 요약. 위하고 비밀번호·토큰·공동인증서는 보내지 않는다.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { openWehago } from '../wehago-browser.js';
import { sessionFromContext } from '../wehago-api.js';
import { autoLogin, hasAutoLoginConfig } from '../wehago-autologin.js';
import { parsePeriod } from '../erp/jobs-def.js';
import { HANDLERS } from './handlers.js';

const envPath = path.join(process.cwd(), '.env');
if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

export const VERSION = 'runner-0.1.0';
const SERVER = (process.env.RUNNER_SERVER || 'http://127.0.0.1:4310').replace(/\/$/, '');
const TOKEN = process.env.RUNNER_TOKEN;
const POLL_MS = 15000;
const once = process.argv.includes('--once');

const stamp = () => new Date().toLocaleTimeString('ko-KR', { hour12: false });
const say = (m) => console.log(`[${stamp()}] ${m}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, p, body) {
  const res = await fetch(`${SERVER}${p}`, {
    method,
    headers: { authorization: `Bearer ${TOKEN}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data.message ?? `서버 오류 ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return data;
}

/** 작업 로그: 모아서 2초마다 서버로 보낸다. */
function logSender(jobId) {
  let buf = [];
  let sending = Promise.resolve();
  const flush = () => {
    if (!buf.length) return sending;
    const lines = buf;
    buf = [];
    sending = sending.then(() => api('POST', `/api/runner/jobs/${jobId}/log`, { lines })).catch((e) => say(`로그 전송 실패: ${e.message}`));
    return sending;
  };
  const timer = setInterval(flush, 2000);
  const log = (message, level = 'info') => {
    say(`  #${jobId} ${message}`);
    buf.push({ at: new Date().toISOString(), level, message: String(message) });
  };
  return { log, close: async () => (clearInterval(timer), flush()) };
}

/** 위하고를 처음 필요할 때 연다. 로그인이 풀려 있으면 .env 정보로 자동 로그인을 한 번 시도한다. */
function wehagoOpener(log) {
  let opened = null;
  const open = async () => {
    if (opened) return opened;
    const browser = await openWehago({ headless: true });
    opened = { browser };
    try {
      opened.session = await sessionFromContext(browser.context);
    } catch {
      if (!hasAutoLoginConfig()) throw new Error('위하고 로그인이 필요합니다. 이 PC에서 위하고에 로그인하거나 .env에 자동 로그인 정보를 넣어 주세요.');
      log('위하고 로그인 필요 → 자동 로그인 시도');
      const r = await autoLogin(browser.page, (m) => log(`자동 로그인: ${m}`));
      if (!r.ok) throw new Error(`위하고 자동 로그인 실패: ${r.message}`);
      opened.session = await sessionFromContext(browser.context);
    }
    return opened;
  };
  // 위하고 Chrome 프로필은 한 번에 하나만 열 수 있으므로 작업마다 닫는다(로컬 웹 화면과 같이 쓰기 위해)
  const close = async () => opened?.browser.close().catch(() => {});
  return { open, close };
}

async function runJob({ job, company }) {
  const { log, close: closeLog } = logSender(job.id);
  const wehago = wehagoOpener(log);
  await api('POST', `/api/runner/jobs/${job.id}/start`);
  say(`작업 #${job.id} 시작: ${company.name} · ${job.jobType} · ${job.period}`);
  try {
    const handler = HANDLERS[job.jobType];
    if (!handler) throw new Error(`이 실행기(${VERSION})는 '${job.jobType}' 작업을 아직 지원하지 않습니다.`);
    const range = parsePeriod(job.period);
    if (!range) throw new Error(`기간 형식 오류: ${job.period}`);
    const result = await handler({ job, company, ...range, wehago: wehago.open, log });
    await wehago.close();
    await closeLog();
    await api('POST', `/api/runner/jobs/${job.id}/complete`, { result });
    say(`작업 #${job.id} 완료: ${result?.summary ?? ''}`);
  } catch (e) {
    await wehago.close();
    log(e.message, 'error');
    await closeLog();
    // 화면에서 취소된 작업이면 서버가 409를 준다. 그 외 보고 실패는 실행기 로그에만 남긴다
    await api('POST', `/api/runner/jobs/${job.id}/fail`, { error: e.message }).catch((x) => say(`오류 보고 실패: ${x.message}`));
    say(`작업 #${job.id} 오류: ${e.message}`);
  }
}

async function main() {
  if (!TOKEN) {
    console.error('.env에 RUNNER_TOKEN이 없습니다. ERP 화면 [실행기]에서 토큰을 발급해 넣어 주세요.');
    process.exit(1);
  }
  say(`실행기 시작 (${VERSION}, ${os.hostname()}) → ${SERVER}`);
  let stop = false;
  process.once('SIGINT', () => {
    say('종료 요청: 진행 중인 작업이 끝나면 멈춥니다.');
    stop = true;
  });
  while (!stop) {
    try {
      await api('POST', '/api/runner/heartbeat', { version: VERSION });
      const next = await api('GET', '/api/runner/jobs/next');
      if (next?.job) {
        await runJob(next);
        if (once) break;
        continue; // 다음 작업을 바로 확인
      }
      if (once) {
        say('배정된 작업이 없습니다.');
        break;
      }
    } catch (e) {
      say(`서버 연결 오류: ${e.message}`);
      if (e.status === 401) process.exit(1); // 토큰 폐기됨
    }
    await sleep(POLL_MS);
  }
}

main();
