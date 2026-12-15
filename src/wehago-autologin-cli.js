// 명령어로 위하고 자동 로그인(창 없이 실행).
// 실행: npm run wehago:autologin   (화면을 보며 확인하려면: npm run wehago:autologin -- --show)

import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openWehago } from './wehago-browser.js';
import { autoLogin } from './wehago-autologin.js';

const envPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');
if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

const { page, close } = await openWehago({ headless: !process.argv.includes('--show') });
try {
  const r = await autoLogin(page);
  console.log(r.ok ? `성공: ${r.message}` : `실패: ${r.message}`);
  if (r.screenshot) console.log(`화면 기록: ${r.screenshot}`);
  process.exitCode = r.ok ? 0 : 1;
} finally {
  await close();
}
