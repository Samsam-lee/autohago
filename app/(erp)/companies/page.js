'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, Topbar, Stat, fmtBizNo, toList, useToast } from '../ui.js';

const EMPTY = { name: '', bizNo: '', wehagoCode: '', typeTags: '수임 고객', taxItems: '부가세', ownerUserId: '' };

// 기본 기간: 지금 진행 중인 부가세 과세기간. 신고 달(1월·7월)에는 직전 과세기간
function defaultPeriod() {
  const t = new Date();
  const y = t.getFullYear();
  const m = t.getMonth() + 1;
  if (m === 1) return `${y - 1}-H2`;
  if (m === 7) return `${y}-H1`;
  return m <= 6 ? `${y}-H1` : `${y}-H2`;
}

export default function Companies() {
  const router = useRouter();
  const toast = useToast();
  const [companies, setCompanies] = useState([]);
  const [users, setUsers] = useState([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [form, setForm] = useState(null); // 추가 양식
  const [period, setPeriod] = useState(defaultPeriod);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [c, u] = await Promise.all([api('/api/erp/companies'), api('/api/erp/users')]);
      setCompanies(c.companies);
      setUsers(u.users);
    } catch (e) {
      toast(e.message, true);
    }
  }, [toast]);
  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return companies;
    return companies.filter((c) =>
      [c.name, c.bizNo, c.wehagoCode, c.ownerName, ...c.typeTags, ...c.taxItems].some((v) => String(v ?? '').toLowerCase().includes(q))
    );
  }, [companies, query]);

  const toggle = (id) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const allOn = visible.length > 0 && visible.every((c) => selected.has(c.id));

  async function add(e) {
    e.preventDefault();
    try {
      const { company } = await api('/api/erp/companies', {
        method: 'POST',
        body: { ...form, typeTags: toList(form.typeTags), taxItems: toList(form.taxItems), ownerUserId: form.ownerUserId || null },
      });
      toast(`${company.name}을(를) 추가했습니다.`);
      setForm(null);
      router.push(`/companies/${company.id}`);
    } catch (e) {
      toast(e.message, true);
    }
  }

  async function createJobs() {
    setBusy(true);
    try {
      const r = await api('/api/erp/jobs', { method: 'POST', body: { companyIds: [...selected], jobType: 'voucher', period } });
      if (r.created.length) toast(`전표처리 작업 ${r.created.length}건을 만들었습니다. 담당 직원 실행기가 가져가 실행합니다.`);
      for (const s of r.skipped) toast(`${s.name}: ${s.reason}`, true);
      setSelected(new Set());
    } catch (e) {
      toast(e.message, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Topbar eyebrow="COMPANIES" title="거래처">
        <button className="btn btn-primary" onClick={() => setForm(form ? null : EMPTY)}>
          {form ? '닫기' : '거래처 추가'}
        </button>
      </Topbar>
      <main>
        <section className="stats">
          <Stat accent label="전체 거래처" value={companies.length} unit="곳" />
          <Stat label="수임 고객" value={companies.filter((c) => c.typeTags.includes('수임 고객')).length} unit="곳" />
          <Stat label="담당 직원 미배정" value={companies.filter((c) => !c.ownerUserId).length} unit="곳" />
          <Stat label="선택" value={selected.size} unit="곳" />
        </section>

        {form && (
          <form className="panel form-grid" onSubmit={add}>
            <label className="field">
              <span>상호 *</span>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required autoFocus />
            </label>
            <label className="field">
              <span>사업자번호</span>
              <input value={form.bizNo} onChange={(e) => setForm({ ...form, bizNo: e.target.value })} placeholder="숫자 10자리" />
            </label>
            <label className="field">
              <span>위하고 회사코드</span>
              <input value={form.wehagoCode} onChange={(e) => setForm({ ...form, wehagoCode: e.target.value })} />
            </label>
            <label className="field">
              <span>담당 직원</span>
              <select value={form.ownerUserId} onChange={(e) => setForm({ ...form, ownerUserId: e.target.value })}>
                <option value="">미배정</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>구분 (쉼표로 여러 개)</span>
              <input value={form.typeTags} onChange={(e) => setForm({ ...form, typeTags: e.target.value })} placeholder="수임 고객, 매출처, 매입처" />
            </label>
            <label className="field">
              <span>신고 세목 (쉼표로 여러 개)</span>
              <input value={form.taxItems} onChange={(e) => setForm({ ...form, taxItems: e.target.value })} placeholder="부가세, 원천세, 종소세" />
            </label>
            <div className="form-actions">
              <button className="btn btn-primary">추가</button>
            </div>
          </form>
        )}

        <div className="toolbar">
          <input className="search" placeholder="상호, 사업자번호, 담당 직원, 세목으로 검색" value={query} onChange={(e) => setQuery(e.target.value)} />
          <span className="count">{visible.length}곳</span>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th className="chk">
                  <input
                    type="checkbox"
                    checked={allOn}
                    onChange={() => setSelected(allOn ? new Set() : new Set(visible.map((c) => c.id)))}
                    aria-label="모두 선택"
                  />
                </th>
                <th>상호</th>
                <th>사업자번호</th>
                <th>구분</th>
                <th>신고 세목</th>
                <th>담당 직원</th>
                <th>위하고 코드</th>
                <th>담당자</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((c) => (
                <tr key={c.id} className={selected.has(c.id) ? 'sel' : ''} onClick={() => toggle(c.id)}>
                  <td className="chk" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} aria-label={`${c.name} 선택`} />
                  </td>
                  <td className="name">
                    <Link href={`/companies/${c.id}`} onClick={(e) => e.stopPropagation()}>
                      {c.name}
                    </Link>
                  </td>
                  <td className="mono nowrap">{fmtBizNo(c.bizNo)}</td>
                  <td>
                    {c.typeTags.map((t) => (
                      <span key={t} className="tag">
                        {t}
                      </span>
                    ))}
                  </td>
                  <td className="sub">{c.taxItems.join(', ')}</td>
                  <td>{c.ownerName ?? <span className="warn-text">미배정</span>}</td>
                  <td className="mono">{c.wehagoCode}</td>
                  <td className="mono">{c.contactCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!visible.length && (
            <div className="empty">{companies.length ? '검색 결과가 없습니다.' : '등록된 거래처가 없습니다. 오른쪽 위 [거래처 추가]로 등록하세요.'}</div>
          )}
        </div>
      </main>

      <footer className="actionbar">
        <div className="selected">
          <strong>{selected.size}</strong>곳 선택
        </div>
        <label className="period">
          기간
          <input value={period} onChange={(e) => setPeriod(e.target.value)} title="예: 2026, 2026-H2(2기), 2026-Q4, 2026-11" />
        </label>
        <div className="tasks">
          <button className="btn btn-primary" disabled={!selected.size || busy} onClick={createJobs}>
            전표처리 작업 만들기
          </button>
          <button className="btn btn-primary" disabled>
            원천세<span className="soon">준비 중</span>
          </button>
          <button className="btn btn-primary" disabled>
            부가세신고<span className="soon">준비 중</span>
          </button>
        </div>
      </footer>
    </>
  );
}
