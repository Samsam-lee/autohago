'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { api, Topbar, StatusBadge, fmtDateTime, useToast, STATUS_LABEL } from '../ui.js';

const FILTERS = [['', '전체'], ...['pending', 'running', 'done', 'failed'].map((s) => [s, STATUS_LABEL[s]])];
const ACTIVE = ['pending', 'assigned', 'running'];

function Jobs() {
  const router = useRouter();
  const sp = useSearchParams();
  const status = sp.get('status') ?? '';
  const openId = sp.get('id');
  const toast = useToast();
  const [jobs, setJobs] = useState([]);
  const [types, setTypes] = useState([]);
  const [detail, setDetail] = useState(null);

  const go = (params) => {
    const q = new URLSearchParams({ ...(status && { status }), ...(openId && { id: openId }), ...params });
    for (const [k, v] of [...q]) if (!v) q.delete(k);
    router.replace(`/jobs${q.size ? `?${q}` : ''}`);
  };

  const load = useCallback(async () => {
    try {
      const r = await api(`/api/erp/jobs${status ? `?status=${status}` : ''}`);
      setJobs(r.jobs);
      setTypes(r.types);
      if (openId) setDetail((await api(`/api/erp/jobs/${openId}`)).job);
      else setDetail(null);
    } catch (e) {
      toast(e.message, true);
    }
  }, [status, openId, toast]);

  useEffect(() => {
    load();
  }, [load]);

  // 대기·진행 중인 작업이 있으면 5초마다 새로 고친다
  const live = jobs.some((j) => ACTIVE.includes(j.status)) || (detail && ACTIVE.includes(detail.status));
  useEffect(() => {
    if (!live) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [live, load]);

  async function act(action) {
    try {
      await api(`/api/erp/jobs/${detail.id}/${action}`, { method: 'POST' });
      toast(action === 'retry' ? '다시 대기열에 넣었습니다.' : '취소했습니다.');
      load();
    } catch (e) {
      toast(e.message, true);
    }
  }

  const typeName = (id) => types.find((t) => t.id === id)?.name ?? id;

  return (
    <>
      <Topbar eyebrow="TAX AUTOMATION" title="세무 작업 현황">
        <button className="btn" onClick={load}>
          새로고침
        </button>
      </Topbar>
      <main className={detail ? 'with-drawer' : ''}>
        <div className="toolbar">
          <div className="seg">
            {FILTERS.map(([k, label]) => (
              <button key={k} className={status === k ? 'on' : ''} onClick={() => go({ status: k })}>
                {label}
              </button>
            ))}
          </div>
          <span className="count">{jobs.length}건 {live && '· 자동 새로고침 중'}</span>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>거래처</th>
                <th>작업</th>
                <th>기간</th>
                <th>상태</th>
                <th>담당 직원</th>
                <th>실행기</th>
                <th>결과</th>
                <th>만든 시각</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id} className={String(j.id) === openId ? 'sel' : ''} onClick={() => go({ id: String(j.id) })}>
                  <td className="mono">{j.id}</td>
                  <td className="name">{j.companyName}</td>
                  <td>{typeName(j.jobType)}</td>
                  <td className="mono">{j.period}</td>
                  <td>
                    <StatusBadge status={j.status} />
                  </td>
                  <td>{j.assignedName ?? <span className="warn-text">미배정</span>}</td>
                  <td className="sub">{j.runnerName}</td>
                  <td className="sub">{j.result?.summary ?? j.errorMessage}</td>
                  <td className="sub nowrap">{fmtDateTime(j.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!jobs.length && (
            <div className="empty">
              작업이 없습니다. <Link href="/companies">거래처</Link>에서 거래처를 선택해 작업을 만드세요.
            </div>
          )}
        </div>
      </main>

      {detail && (
        <aside className="drawer">
          <div className="drawer-head">
            <div>
              <div className="eyebrow">작업 #{detail.id}</div>
              <h3>
                {detail.companyName} · {typeName(detail.jobType)} · {detail.period}
              </h3>
            </div>
            <button className="btn btn-small" onClick={() => go({ id: '' })}>
              닫기
            </button>
          </div>
          <dl className="kv">
            <dt>상태</dt>
            <dd>
              <StatusBadge status={detail.status} /> {detail.attempts > 0 && <span className="sub">시도 {detail.attempts}회</span>}
            </dd>
            <dt>담당 / 실행기</dt>
            <dd>
              {detail.assignedName ?? '미배정'} / {detail.runnerName ?? '–'}
            </dd>
            <dt>시작 · 종료</dt>
            <dd>
              {fmtDateTime(detail.startedAt) || '–'} · {fmtDateTime(detail.finishedAt) || '–'}
            </dd>
            {detail.result?.summary && (
              <>
                <dt>결과</dt>
                <dd>{detail.result.summary}</dd>
              </>
            )}
            {detail.errorMessage && (
              <>
                <dt>오류</dt>
                <dd className="warn-text">{detail.errorMessage}</dd>
              </>
            )}
          </dl>
          <div className="drawer-actions">
            {['failed', 'canceled'].includes(detail.status) && (
              <button className="btn btn-primary" onClick={() => act('retry')}>
                다시 실행
              </button>
            )}
            {ACTIVE.includes(detail.status) && (
              <button className="btn" onClick={() => act('cancel')}>
                작업 취소
              </button>
            )}
          </div>
          <h4>진행 로그</h4>
          <pre className="logbox">
            {detail.logs.length
              ? detail.logs.map((l) => `${fmtDateTime(l.at)}  ${l.level === 'info' ? '' : `[${l.level}] `}${l.message}`).join('\n')
              : '아직 로그가 없습니다.'}
          </pre>
        </aside>
      )}
    </>
  );
}

export default function JobsPage() {
  return (
    <Suspense>
      <Jobs />
    </Suspense>
  );
}
