// ERP 데이터 읽기·쓰기. Route Handler는 여기 함수만 부르고 SQL은 이 파일에만 둔다.

import { db, tx, now, json } from './db.js';
import { HttpError } from './http.js';
import { JOB_TYPES, parsePeriod } from './jobs-def.js';

// ---------- 감사 로그 ----------

export function audit(userId, action, targetType = null, targetId = null, detail = null) {
  db()
    .prepare('insert into audit_logs (user_id, action, target_type, target_id, detail, created_at) values (?, ?, ?, ?, ?, ?)')
    .run(userId ?? null, action, targetType, targetId, detail == null ? null : JSON.stringify(detail), now());
}

// ---------- 입력 정리 ----------

const str = (v, max = 200) => (v == null ? null : String(v).trim().slice(0, max) || null);
const strList = (v) => (Array.isArray(v) ? [...new Set(v.map((x) => String(x).trim()).filter(Boolean))].slice(0, 30) : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

function userExists(id) {
  return id == null || !!db().prepare('select 1 from users where id = ? and active = 1').get(id);
}

// ---------- 직원 ----------

export const listUsers = () => db().prepare('select id, email, name, role from users where active = 1 order by name').all();

// ---------- 거래처 ----------

function companyRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    name: r.name,
    bizNo: r.biz_no,
    typeTags: json(r.type_tags, []),
    wehagoCode: r.wehago_code,
    taxItems: json(r.tax_items, []),
    ownerUserId: r.owner_user_id,
    ownerName: r.owner_name ?? null,
    driveFolderId: r.drive_folder_id,
    memo: r.memo,
    wehago: json(r.wehago, {}),
    slipRules: json(r.slip_rules, {}),
    contactCount: r.contact_count ?? undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const COMPANY_SELECT = `
  select c.*, u.name as owner_name,
         (select count(*) from contacts k where k.company_id = c.id) as contact_count
  from companies c left join users u on u.id = c.owner_user_id`;

export const listCompanies = () => db().prepare(`${COMPANY_SELECT} order by c.name`).all().map(companyRow);

export function getCompany(id) {
  const c = companyRow(db().prepare(`${COMPANY_SELECT} where c.id = ?`).get(id));
  if (!c) throw new HttpError(404, '거래처를 찾을 수 없습니다.');
  c.contacts = db().prepare('select * from contacts where company_id = ? order by id').all(id).map(contactRow);
  c.jobs = listJobs({ companyId: id, limit: 20 });
  return c;
}

/** 화면 입력 → 테이블 값. partial이면 들어온 필드만 바꾼다. */
function companyFields(b, partial) {
  const f = {};
  const has = (k) => !partial || k in b;
  if (has('name')) {
    f.name = str(b.name);
    if (!f.name) throw new HttpError(400, '상호를 입력하세요.');
  }
  if (has('bizNo')) {
    const d = String(b.bizNo ?? '').replace(/\D/g, '');
    if (d && d.length !== 10) throw new HttpError(400, '사업자번호는 숫자 10자리입니다.');
    f.biz_no = d || null;
  }
  if (has('typeTags')) f.type_tags = JSON.stringify(strList(b.typeTags));
  if (has('wehagoCode')) f.wehago_code = str(b.wehagoCode, 40);
  if (has('taxItems')) f.tax_items = JSON.stringify(strList(b.taxItems));
  if (has('ownerUserId')) {
    f.owner_user_id = b.ownerUserId == null || b.ownerUserId === '' ? null : Number(b.ownerUserId);
    if (!userExists(f.owner_user_id)) throw new HttpError(400, '담당 직원을 찾을 수 없습니다.');
  }
  if (has('driveFolderId')) f.drive_folder_id = str(b.driveFolderId, 120);
  if (has('memo')) f.memo = String(b.memo ?? '').slice(0, 20000);
  if (has('wehago')) f.wehago = JSON.stringify(obj(b.wehago));
  if (has('slipRules')) f.slip_rules = JSON.stringify(obj(b.slipRules));
  return f;
}

function uniqueCode(e) {
  if (/UNIQUE constraint failed: companies.wehago_code/.test(e.message)) throw new HttpError(409, '같은 위하고 회사코드의 거래처가 이미 있습니다.');
  throw e;
}

export function createCompany(b, userId) {
  const f = companyFields(b, false);
  const t = now();
  const cols = Object.keys(f);
  try {
    const r = db()
      .prepare(`insert into companies (${cols.join(', ')}, created_at, updated_at) values (${cols.map(() => '?').join(', ')}, ?, ?)`)
      .run(...Object.values(f), t, t);
    const id = Number(r.lastInsertRowid);
    audit(userId, 'company.create', 'company', id, { name: f.name });
    return getCompany(id);
  } catch (e) {
    uniqueCode(e);
  }
}

export function updateCompany(id, b, userId) {
  getCompany(id);
  const f = companyFields(b, true);
  const cols = Object.keys(f);
  if (cols.length) {
    try {
      db()
        .prepare(`update companies set ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ? where id = ?`)
        .run(...Object.values(f), now(), id);
    } catch (e) {
      uniqueCode(e);
    }
    // 위하고 파라미터·메모 원문은 로그에 남기지 않고 바뀐 항목 이름만 남긴다
    audit(userId, 'company.update', 'company', id, { fields: cols });
  }
  return getCompany(id);
}

// ---------- 담당자 ----------

function contactRow(r) {
  return { id: r.id, companyId: r.company_id, name: r.name, title: r.title, phone: r.phone, email: r.email, createdAt: r.created_at };
}

export function addContact(companyId, b, userId) {
  getCompany(companyId);
  const name = str(b.name, 80);
  if (!name) throw new HttpError(400, '이름을 입력하세요.');
  const r = db()
    .prepare('insert into contacts (company_id, name, title, phone, email, created_at) values (?, ?, ?, ?, ?, ?)')
    .run(companyId, name, str(b.title, 80), str(b.phone, 40), str(b.email, 120), now());
  audit(userId, 'contact.create', 'contact', Number(r.lastInsertRowid), { companyId });
  return contactRow(db().prepare('select * from contacts where id = ?').get(r.lastInsertRowid));
}

export function deleteContact(companyId, contactId, userId) {
  const r = db().prepare('delete from contacts where id = ? and company_id = ?').run(contactId, companyId);
  if (!r.changes) throw new HttpError(404, '담당자를 찾을 수 없습니다.');
  audit(userId, 'contact.delete', 'contact', contactId, { companyId });
}

// ---------- 세무 작업 ----------

function jobRow(r) {
  return {
    id: r.id,
    companyId: r.company_id,
    companyName: r.company_name,
    jobType: r.job_type,
    period: r.period,
    assignedUserId: r.assigned_user_id,
    assignedName: r.assigned_name,
    runnerId: r.runner_id,
    runnerName: r.runner_name,
    status: r.status,
    attempts: r.attempts,
    result: json(r.result, null),
    resultFileId: r.result_file_id,
    errorMessage: r.error_message,
    createdAt: r.created_at,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
  };
}

const JOB_SELECT = `
  select j.*, c.name as company_name, u.name as assigned_name, r.pc_name as runner_name
  from tax_jobs j
  join companies c on c.id = j.company_id
  left join users u on u.id = j.assigned_user_id
  left join runners r on r.id = j.runner_id`;

export function listJobs({ companyId, status, limit = 200 } = {}) {
  const where = [];
  const args = [];
  if (companyId) where.push('j.company_id = ?') && args.push(companyId);
  if (status) where.push('j.status = ?') && args.push(status);
  const sql = `${JOB_SELECT} ${where.length ? `where ${where.join(' and ')}` : ''} order by j.id desc limit ?`;
  return db().prepare(sql).all(...args, Math.min(Number(limit) || 200, 1000)).map(jobRow);
}

export function getJob(id) {
  const r = db().prepare(`${JOB_SELECT} where j.id = ?`).get(id);
  if (!r) throw new HttpError(404, '작업을 찾을 수 없습니다.');
  const job = jobRow(r);
  job.logs = db().prepare('select at, level, message from tax_job_logs where job_id = ? order by id').all(id);
  return job;
}

/**
 * 거래처 여러 곳에 같은 작업을 만든다. 담당 직원을 지정하지 않으면 거래처 담당 직원에게 배정한다.
 * 같은 거래처·종류·기간의 작업이 이미 대기·진행 중이면 새로 만들지 않는다.
 */
export function createJobs({ companyIds, jobType, period, assignedUserId }, userId) {
  const type = JOB_TYPES.find((t) => t.id === jobType);
  if (!type) throw new HttpError(400, '알 수 없는 작업 종류입니다.');
  if (!type.ready) throw new HttpError(400, `${type.name}은(는) 아직 준비 중입니다.`);
  if (!parsePeriod(period)) throw new HttpError(400, '기간 형식이 올바르지 않습니다. 예: 2026, 2026-H2, 2026-Q4, 2026-11');
  const ids = [...new Set((Array.isArray(companyIds) ? companyIds : []).map(Number))].filter(Number.isInteger);
  if (!ids.length) throw new HttpError(400, '거래처를 선택하세요.');
  const forced = assignedUserId == null || assignedUserId === '' ? null : Number(assignedUserId);
  if (!userExists(forced)) throw new HttpError(400, '담당 직원을 찾을 수 없습니다.');
  const p = String(period).trim().toUpperCase();

  return tx((d) => {
    const created = [];
    const skipped = [];
    for (const cid of ids) {
      const c = d.prepare('select id, name, owner_user_id from companies where id = ?').get(cid);
      if (!c) throw new HttpError(400, `거래처 ${cid}를 찾을 수 없습니다.`);
      const dup = d
        .prepare(`select id from tax_jobs where company_id = ? and job_type = ? and period = ? and status in ('pending','assigned','running')`)
        .get(cid, jobType, p);
      if (dup) {
        skipped.push({ companyId: cid, name: c.name, reason: `이미 대기·진행 중인 작업 #${dup.id}` });
        continue;
      }
      const r = d
        .prepare('insert into tax_jobs (company_id, job_type, period, assigned_user_id, status, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?)')
        .run(cid, jobType, p, forced ?? c.owner_user_id ?? null, 'pending', userId, now());
      created.push(Number(r.lastInsertRowid));
    }
    if (created.length) audit(userId, 'job.create', 'tax_job', null, { jobType, period: p, ids: created });
    return { created, skipped };
  });
}

export function retryJob(id, userId) {
  const r = db()
    .prepare(`update tax_jobs set status = 'pending', runner_id = null, error_message = null, finished_at = null where id = ? and status in ('failed','canceled')`)
    .run(id);
  if (!r.changes) throw new HttpError(409, '오류 또는 취소된 작업만 다시 실행할 수 있습니다.');
  audit(userId, 'job.retry', 'tax_job', id);
  return getJob(id);
}

export function cancelJob(id, userId) {
  const r = db()
    .prepare(`update tax_jobs set status = 'canceled', finished_at = ? where id = ? and status in ('pending','assigned','running')`)
    .run(now(), id);
  if (!r.changes) throw new HttpError(409, '대기·배정·진행 중인 작업만 취소할 수 있습니다.');
  audit(userId, 'job.cancel', 'tax_job', id);
  return getJob(id);
}

// ---------- 실행기 ----------

const ONLINE_MS = 2 * 60 * 1000;

export function listRunners(user) {
  const rows = db()
    .prepare(
      `select r.id, r.user_id, u.name as user_name, r.pc_name, r.last_seen_at, r.version, r.revoked_at, r.created_at
       from runners r join users u on u.id = r.user_id
       ${user.role === 'admin' ? '' : 'where r.user_id = ?'} order by r.id desc`
    )
    .all(...(user.role === 'admin' ? [] : [user.id]));
  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    userName: r.user_name,
    pcName: r.pc_name,
    lastSeenAt: r.last_seen_at,
    online: !r.revoked_at && !!r.last_seen_at && Date.now() - Date.parse(r.last_seen_at) < ONLINE_MS,
    version: r.version,
    revoked: !!r.revoked_at,
    createdAt: r.created_at,
  }));
}

export function revokeRunner(id, user) {
  const r = db().prepare('select user_id from runners where id = ?').get(id);
  if (!r) throw new HttpError(404, '실행기를 찾을 수 없습니다.');
  if (user.role !== 'admin' && r.user_id !== user.id) throw new HttpError(403, '본인 실행기만 폐기할 수 있습니다.');
  db().prepare('update runners set revoked_at = ? where id = ? and revoked_at is null').run(now(), id);
  audit(user.id, 'runner.revoke', 'runner', id);
}

// ---------- 실행기 API (실행기 토큰으로 호출) ----------

export function runnerHeartbeat(runner, version) {
  db().prepare('update runners set last_seen_at = ?, version = ? where id = ?').run(now(), str(version, 40), runner.id);
}

/**
 * 이 실행기 사용자에게 배정된 다음 작업을 가져간다.
 * 이 실행기가 가져갔지만 시작하지 못한 작업(실행기 재시작 등)이 있으면 그것부터 돌려준다.
 */
export function takeNextJob(runner) {
  return tx((d) => {
    let j = d.prepare(`select id from tax_jobs where status = 'assigned' and runner_id = ? order by id limit 1`).get(runner.id);
    if (!j) {
      j = d.prepare(`select id from tax_jobs where status = 'pending' and assigned_user_id = ? order by id limit 1`).get(runner.user_id);
      if (!j) return null;
      d.prepare(`update tax_jobs set status = 'assigned', runner_id = ? where id = ?`).run(runner.id, j.id);
    }
    const job = d.prepare('select * from tax_jobs where id = ?').get(j.id);
    const c = d.prepare('select * from companies where id = ?').get(job.company_id);
    // 실행기에 필요한 값만 보낸다
    return {
      job: { id: job.id, jobType: job.job_type, period: job.period, attempts: job.attempts },
      company: {
        id: c.id,
        name: c.name,
        bizNo: c.biz_no,
        wehagoCode: c.wehago_code,
        wehago: json(c.wehago, {}),
        slipRules: json(c.slip_rules, {}),
      },
    };
  });
}

function ownJob(runner, id, status) {
  const j = db().prepare('select id, status, runner_id from tax_jobs where id = ?').get(id);
  if (!j || j.runner_id !== runner.id) throw new HttpError(404, '이 실행기에 배정된 작업이 아닙니다.');
  if (j.status !== status) throw new HttpError(409, `작업 상태가 '${j.status}'라 처리할 수 없습니다.`);
}

export function runnerStart(runner, id) {
  ownJob(runner, id, 'assigned');
  db().prepare(`update tax_jobs set status = 'running', attempts = attempts + 1, started_at = ? where id = ?`).run(now(), id);
}

export function runnerLog(runner, id, lines) {
  ownJob(runner, id, 'running');
  const ins = db().prepare('insert into tax_job_logs (job_id, at, level, message) values (?, ?, ?, ?)');
  for (const l of (Array.isArray(lines) ? lines : []).slice(0, 200)) {
    const level = ['info', 'warn', 'error'].includes(l?.level) ? l.level : 'info';
    ins.run(id, str(l?.at, 40) ?? now(), level, String(l?.message ?? '').slice(0, 2000));
  }
}

export function runnerComplete(runner, id, { result, resultFileId }) {
  ownJob(runner, id, 'running');
  db()
    .prepare(`update tax_jobs set status = 'done', result = ?, result_file_id = ?, finished_at = ? where id = ?`)
    .run(JSON.stringify(result ?? null).slice(0, 100000), str(resultFileId, 120), now(), id);
}

export function runnerFail(runner, id, { error }) {
  ownJob(runner, id, 'running');
  db()
    .prepare(`update tax_jobs set status = 'failed', error_message = ?, finished_at = ? where id = ?`)
    .run(String(error ?? '알 수 없는 오류').slice(0, 4000), now(), id);
}

// ---------- 대시보드 ----------

export function dashboard() {
  const d = db();
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
  const count = (sql, ...a) => d.prepare(sql).get(...a).n;
  const byStatus = Object.fromEntries(
    d.prepare('select status, count(*) as n from tax_jobs where created_at >= ? group by status').all(monthStart).map((r) => [r.status, r.n])
  );
  return {
    companies: count('select count(*) as n from companies'),
    noOwner: count('select count(*) as n from companies where owner_user_id is null'),
    openProjects: count(`select count(*) as n from projects where status = 'open'`),
    jobsThisMonth: byStatus,
    failedJobs: listJobs({ status: 'failed', limit: 10 }),
    unassignedJobs: count(`select count(*) as n from tax_jobs where status = 'pending' and assigned_user_id is null`),
    runnersOnline: count('select count(*) as n from runners where revoked_at is null and last_seen_at > ?', new Date(Date.now() - ONLINE_MS).toISOString()),
    deadlines: d
      .prepare(`select e.id, e.title, e.start_at, c.name as company_name from events e left join companies c on c.id = e.company_id
                where e.type = 'tax_deadline' and e.start_at >= ? order by e.start_at limit 10`)
      .all(now().slice(0, 10)),
  };
}
