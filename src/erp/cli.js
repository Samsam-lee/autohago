// ERP 관리 명령
//
//   npm run erp -- add-user <이메일> <이름> [admin|staff]     비밀번호는 실행 중에 입력(화면에 남지 않음)
//   npm run erp -- passwd <이메일>                           비밀번호 변경
//   npm run erp -- import-conf <설정.json...> [--owner 이메일] 기존 profile/companies 설정을 거래처로 가져오기
//   npm run erp -- users                                    직원 목록

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { db, now } from './db.js';
import { hashPassword } from './auth.js';
import { audit } from './repo.js';

const envPath = path.join(process.cwd(), '.env');
if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

/** 입력을 화면에 보이지 않게 받는다. */
function askHidden(q) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => rl.output.write(s.startsWith(q) ? s : '');
    rl.question(q, (a) => {
      rl.close();
      process.stdout.write('\n');
      resolve(a);
    });
  });
}

async function newPassword() {
  const pw = await askHidden('비밀번호(10자 이상): ');
  if (pw.length < 10) throw new Error('비밀번호는 10자 이상이어야 합니다.');
  if ((await askHidden('비밀번호 확인: ')) !== pw) throw new Error('비밀번호가 서로 다릅니다.');
  return pw;
}

const BOM = String.fromCharCode(0xfeff);
const readJson = (f) => {
  const t = fs.readFileSync(f, 'utf8');
  return JSON.parse(t.startsWith(BOM) ? t.slice(1) : t);
};

const commands = {
  async 'add-user'(email, name, role = 'staff') {
    if (!email || !name) throw new Error('사용법: add-user <이메일> <이름> [admin|staff]');
    if (!['admin', 'staff'].includes(role)) throw new Error('역할은 admin 또는 staff');
    const hash = hashPassword(await newPassword());
    const r = db()
      .prepare('insert into users (email, name, role, password_hash, created_at) values (?, ?, ?, ?, ?)')
      .run(email.trim().toLowerCase(), name, role, hash, now());
    audit(null, 'user.create', 'user', Number(r.lastInsertRowid), { email, role, via: 'cli' });
    console.log(`직원을 추가했습니다: ${name} (${role})`);
  },

  async passwd(email) {
    const u = db().prepare('select id from users where email = ?').get(String(email ?? '').toLowerCase());
    if (!u) throw new Error('해당 이메일의 직원이 없습니다.');
    db().prepare('update users set password_hash = ? where id = ?').run(hashPassword(await newPassword()), u.id);
    db().prepare('delete from sessions where user_id = ?').run(u.id); // 기존 로그인 모두 해제
    audit(null, 'user.passwd', 'user', u.id, { via: 'cli' });
    console.log('비밀번호를 바꿨습니다. 기존 로그인은 모두 해제됐습니다.');
  },

  async users() {
    for (const u of db().prepare('select id, email, name, role, active from users order by id').all())
      console.log(`${u.id}\t${u.email}\t${u.name}\t${u.role}${u.active ? '' : '\t(비활성)'}`);
  },

  /** profile/companies/<code>.json (기존 로컬 전표처리 설정) → companies. 같은 위하고 코드가 있으면 갱신. */
  async 'import-conf'(...args) {
    const oi = args.indexOf('--owner');
    const ownerEmail = oi >= 0 ? args.splice(oi, 2)[1] : null;
    const owner = ownerEmail && db().prepare('select id from users where email = ?').get(ownerEmail.toLowerCase());
    if (ownerEmail && !owner) throw new Error(`직원을 찾을 수 없습니다: ${ownerEmail}`);
    if (!args.length) throw new Error('사용법: import-conf <설정.json...> [--owner 이메일]');
    for (const f of args) {
      const c = readJson(f);
      const code = String(c.clientCode ?? path.basename(f, '.json'));
      const wehago = { cno: c.cno, ccode: c.ccode, gisu: c.gisu, ymInsa: c.ymInsa, cnoTaxnum: c.cnoTaxnum, userId: c.userId };
      const slip = { noEmployee: !!c.noEmployee, overrides: c.overrides ?? {} };
      const t = now();
      const ex = db().prepare('select id from companies where wehago_code = ?').get(code);
      if (ex) {
        db()
          .prepare('update companies set wehago = ?, slip_rules = ?, owner_user_id = coalesce(?, owner_user_id), updated_at = ? where id = ?')
          .run(JSON.stringify(wehago), JSON.stringify(slip), owner?.id ?? null, t, ex.id);
        console.log(`갱신: ${c.name ?? code}`);
      } else {
        db()
          .prepare(
            `insert into companies (name, wehago_code, type_tags, tax_items, owner_user_id, wehago, slip_rules, created_at, updated_at)
             values (?, ?, '["수임 고객"]', '["부가세"]', ?, ?, ?, ?, ?)`
          )
          .run(c.name ?? code, code, owner?.id ?? null, JSON.stringify(wehago), JSON.stringify(slip), t, t);
        console.log(`추가: ${c.name ?? code}`);
      }
      audit(null, 'company.import', 'company', null, { code, via: 'cli' });
    }
  },
};

const [cmd, ...rest] = process.argv.slice(2);
if (!commands[cmd]) {
  console.log('명령: add-user, passwd, users, import-conf  (자세한 사용법은 src/erp/cli.js 첫머리)');
  process.exit(cmd ? 1 : 0);
}
commands[cmd](...rest).catch((e) => {
  console.error(e.message);
  process.exit(1);
});
