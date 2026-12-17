'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, Topbar, Stat, StatusBadge, fmtDateTime, useToast } from './ui.js';

export default function Dashboard() {
  const [d, setD] = useState(null);
  const toast = useToast();

  useEffect(() => {
    api('/api/erp/dashboard').then(setD).catch((e) => toast(e.message, true));
  }, [toast]);

  const m = d?.jobsThisMonth ?? {};
  const total = Object.values(m).reduce((a, b) => a + b, 0);

  return (
    <>
      <Topbar eyebrow="DASHBOARD" title="전체 현황" />
      <main>
        <section className="stats">
          <Stat accent label="전체 거래처" value={d?.companies ?? '–'} unit="곳" />
          <Stat label="담당 직원 미배정" value={d?.noOwner ?? '–'} unit="곳" />
          <Stat label="이번 달 세무 작업 완료" value={d ? `${m.done ?? 0} / ${total}` : '–'} unit="건" />
          <Stat label="실행기 연결" value={d?.runnersOnline ?? '–'} unit="대" />
        </section>

        <div className="grid-2">
          <section className="panel">
            <div className="panel-head">
              <h3>자동화 오류</h3>
              <Link href="/jobs?status=failed" className="panel-link">
                전체 보기
              </Link>
            </div>
            {d?.failedJobs?.length ? (
              <ul className="list">
                {d.failedJobs.map((j) => (
                  <li key={j.id}>
                    <Link href={`/jobs?id=${j.id}`}>
                      <StatusBadge status={j.status} /> <strong>{j.companyName}</strong> · {j.period}
                      <div className="sub">{j.errorMessage}</div>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="panel-empty">오류 난 작업이 없습니다.</p>
            )}
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3>이번 달 작업 상태</h3>
            </div>
            {total ? (
              <ul className="list status-list">
                {['pending', 'assigned', 'running', 'done', 'failed', 'canceled']
                  .filter((s) => m[s])
                  .map((s) => (
                    <li key={s}>
                      <StatusBadge status={s} /> <span className="mono">{m[s]}건</span>
                    </li>
                  ))}
              </ul>
            ) : (
              <p className="panel-empty">이번 달 만든 작업이 없습니다.</p>
            )}
            {d?.unassignedJobs > 0 && <p className="warn-line">담당 직원이 없어 실행되지 않는 작업 {d.unassignedJobs}건</p>}
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3>마감 임박 신고</h3>
            </div>
            {d?.deadlines?.length ? (
              <ul className="list">
                {d.deadlines.map((e) => (
                  <li key={e.id}>
                    {fmtDateTime(e.start_at)} · {e.company_name ?? ''} {e.title}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="panel-empty">일정 모듈이 준비되면 세목별 신고 마감이 여기에 표시됩니다.</p>
            )}
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3>진행 중 프로젝트</h3>
            </div>
            <p className="panel-empty">{d ? `${d.openProjects}건` : ''} · 프로젝트 화면은 준비 중입니다.</p>
          </section>
        </div>
      </main>
    </>
  );
}
