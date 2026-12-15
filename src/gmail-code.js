// Gmail(IMAP)에서 위하고 2차인증 메일을 찾아 인증번호를 꺼낸다.
// 필요한 .env 값: GMAIL_USER, GMAIL_APP_PASSWORD (Google 계정 > 보안 > 앱 비밀번호)

import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';

const SENDER_HINT = /wehago|douzone|더존|위하고/i;

/** 메일 본문에서 인증번호를 찾는다. "인증번호 … 123456" 형태를 우선하고, 없으면 6자리 숫자. */
export function extractCode(text) {
  const near = text.match(/인증\s*(?:번호|코드)[^0-9]{0,60}(\d{4,8})/);
  if (near) return near[1];
  const six = text.match(/(?<!\d)\d{6}(?!\d)/);
  return six ? six[0] : null;
}

/**
 * since 이후에 도착한 위하고 인증 메일이 올 때까지 기다려 인증번호를 돌려준다.
 * @param {{ since: Date, timeoutMs?: number }} opts
 */
export async function waitForWehagoCode({ since, timeoutMs = 120000 }) {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) throw new Error('.env에 GMAIL_USER, GMAIL_APP_PASSWORD가 없습니다.');

  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user, pass }, logger: false });
  await client.connect();
  try {
    const deadline = Date.now() + timeoutMs;
    // 메일 서버 시각과 PC 시각 차이를 감안해 1분 여유를 둔다
    const after = new Date(since.getTime() - 60000);
    while (Date.now() < deadline) {
      const lock = await client.getMailboxLock('INBOX');
      try {
        const uids = (await client.search({ since: after }, { uid: true })) || [];
        // 최신 메일부터 확인
        for (const uid of uids.slice(-20).reverse()) {
          const msg = await client.fetchOne(uid, { source: true, internalDate: true }, { uid: true });
          if (!msg || msg.internalDate < after) continue;
          const mail = await simpleParser(msg.source);
          const from = mail.from?.text ?? '';
          const head = `${from} ${mail.subject ?? ''}`;
          if (!SENDER_HINT.test(head)) continue;
          const code = extractCode(`${mail.subject ?? ''}\n${mail.text ?? ''}\n${(mail.html || '').replace(/<[^>]+>/g, ' ')}`);
          if (code) return code;
        }
      } finally {
        lock.release();
      }
      await new Promise((r) => setTimeout(r, 5000));
    }
    throw new Error('제한 시간 안에 위하고 인증 메일을 찾지 못했습니다.');
  } finally {
    await client.logout().catch(() => {});
  }
}
