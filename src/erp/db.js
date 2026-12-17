// ERP 데이터베이스 (Node 내장 SQLite). 서버 1대 기준이라 파일 하나로 시작한다.
// 나중에 사용자가 늘면 같은 스키마로 PostgreSQL로 옮길 수 있게 표준 SQL만 쓴다.
//
// 파일: data/erp.db (git 제외). 위치를 바꾸려면 .env의 ERP_DB.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
create table if not exists users (
  id integer primary key,
  email text not null unique,
  name text not null,
  role text not null default 'staff' check (role in ('admin', 'staff')),
  password_hash text not null,
  active integer not null default 1,
  created_at text not null
);

create table if not exists sessions (
  token_hash text primary key,
  user_id integer not null references users(id),
  expires_at text not null,
  created_at text not null
);

-- 거래처: 매출처·매입처·수임 고객을 한 테이블에 두고 type_tags로 구분한다
create table if not exists companies (
  id integer primary key,
  name text not null,
  biz_no text,
  type_tags text not null default '[]',
  wehago_code text unique,
  tax_items text not null default '[]',
  owner_user_id integer references users(id),
  drive_folder_id text,
  memo text not null default '',
  wehago text not null default '{}',      -- 위하고 회계 파라미터 {cno, ccode, gisu, ymInsa, cnoTaxnum, userId}
  slip_rules text not null default '{}',  -- 전표처리 분류 설정 {noEmployee, overrides}
  created_at text not null,
  updated_at text not null
);

create table if not exists contacts (
  id integer primary key,
  company_id integer not null references companies(id) on delete cascade,
  name text not null,
  title text,
  phone text,
  email text,
  card_image_url text,
  google_contact_id text,
  created_at text not null
);

create table if not exists projects (
  id integer primary key,
  company_id integer references companies(id),
  name text not null,
  status text not null default 'open',
  assignee_user_id integer references users(id),
  start_date text,
  due_date text,
  created_at text not null
);

create table if not exists events (
  id integer primary key,
  type text not null check (type in ('meeting', 'vacation', 'early_leave', 'tax_deadline')),
  user_id integer references users(id),
  company_id integer references companies(id),
  title text,
  start_at text not null,
  end_at text,
  approval_status text,
  google_event_id text,
  created_at text not null
);

create table if not exists runners (
  id integer primary key,
  user_id integer not null references users(id),
  pc_name text not null,
  api_token_hash text not null unique,
  last_seen_at text,
  version text,
  revoked_at text,
  created_at text not null
);

create table if not exists tax_jobs (
  id integer primary key,
  company_id integer not null references companies(id),
  job_type text not null,
  period text not null,
  assigned_user_id integer references users(id),
  runner_id integer references runners(id),
  status text not null default 'pending'
    check (status in ('pending', 'assigned', 'running', 'done', 'failed', 'canceled')),
  attempts integer not null default 0,
  result text,            -- 실행기가 보고한 요약(JSON)
  result_file_id text,    -- 드라이브 파일 ID
  error_message text,
  created_by integer references users(id),
  created_at text not null,
  started_at text,
  finished_at text
);
create index if not exists tax_jobs_status on tax_jobs(status, assigned_user_id);

create table if not exists tax_job_logs (
  id integer primary key,
  job_id integer not null references tax_jobs(id) on delete cascade,
  at text not null,
  level text not null default 'info',
  message text not null
);

create table if not exists audit_logs (
  id integer primary key,
  user_id integer,
  action text not null,
  target_type text,
  target_id integer,
  detail text,
  created_at text not null
);
`;

export const now = () => new Date().toISOString();

function open() {
  const file = process.env.ERP_DB || path.join(process.cwd(), 'data', 'erp.db');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('pragma journal_mode = wal; pragma foreign_keys = on; pragma busy_timeout = 5000;');
  db.exec(SCHEMA);
  return db;
}

// Next 개발 모드는 모듈을 다시 불러오므로 연결은 globalThis에 하나만 둔다
export function db() {
  return (globalThis.__erpDb ??= open());
}

/** 여러 문장을 한 트랜잭션으로 실행한다. */
export function tx(fn) {
  const d = db();
  d.exec('begin immediate');
  try {
    const r = fn(d);
    d.exec('commit');
    return r;
  } catch (e) {
    d.exec('rollback');
    throw e;
  }
}

export const json = (s, fallback) => {
  try {
    return s == null ? fallback : JSON.parse(s);
  } catch {
    return fallback;
  }
};
