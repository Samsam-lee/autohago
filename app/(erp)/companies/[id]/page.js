'use client';

import Link from 'next/link';
import { use, useCallback, useEffect, useState } from 'react';
import { api, Topbar, StatusBadge, fmtDateTime, toList, useToast } from '../../ui.js';

const WEHAGO_FIELDS = [
  ['cno', '회사번호(cno)'],
  ['ccode', '회사 키(ccode)'],
  ['gisu', '기수'],
  ['ymInsa', '인사 연도'],
  ['cnoTaxnum', '세무 번호(cnoTaxnum)'],
  ['userId', '위하고 아이디 (비우면 실행기 PC 설정 사용)'],
];
const NUMERIC = new Set(['cno', 'gisu', 'ymInsa', 'cnoTaxnum']);

/** 회사 정보 → 편집용 문자열 값 */
function toForm(c) {
  return {
    name: c.name,
    bizNo: c.bizNo ?? '',
    wehagoCode: c.wehagoCode ?? '',
    typeTags: c.typeTags.join(', '),
    taxItems: c.taxItems.join(', '),
    ownerUserId: c.ownerUserId ?? '',
    driveFolderId: c.driveFolderId ?? '',
    memo: c.memo ?? '',
    wehago: Object.fromEntries(WEHAGO_FIELDS.map(([k]) => [k, c.wehago[k] ?? ''])),
    noEmployee: !!c.slipRules.noEmployee,
    overrides: JSON.stringify(c.slipRules.overrides ?? {}, null, 2),
  };
}

export default function CompanyDetail({ params }) {
  const { id } = use(params);
  const toast = useToast();
  const [c, setC] = useState(null);
  const [f, setF] = useState(null);
  const [users, setUsers] = useState([]);
  const [contact, setContact] = useState({ name: '', title: '', phone: '', email: '' });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const [{ company }, { users }] = await Promise.all([api(`/api/erp/companies/${id}`), api('/api/erp/users')]);
      setC(company);
      setF(toForm(company));
      setUsers(users);
    } catch (e) {
      toast(e.message, true);
    }
  }, [id, toast]);
  useEffect(() => {
    load();
  }, [load]);

  async function save(e) {
    e.preventDefault();
    let overrides;
    try {
      overrides = JSON.parse(f.overrides || '{}');
    } catch {
      return toast('건별 지정은 JSON 형식이어야 합니다.', true);
    }
    const wehago = {};
    for (const [k] of WEHAGO_FIELDS) {
      const v = String(f.wehago[k] ?? '').trim();
      if (v) wehago[k] = NUMERIC.has(k) ? Number(v) : v;
    }
    setSaving(true);
    try {
      const { company } = await api(`/api/erp/companies/${id}`, {
        method: 'PATCH',
        body: {
          name: f.name,
          bizNo: f.bizNo,
          wehagoCode: f.wehagoCode,
          typeTags: toList(f.typeTags),
          taxItems: toList(f.taxItems),
          ownerUserId: f.ownerUserId || null,
          driveFolderId: f.driveFolderId,
          memo: f.memo,
          wehago,
          slipRules: { ...c.slipRules, noEmployee: f.noEmployee, overrides },
        },
      });
      setC(company);
      setF(toForm(company));
      toast('저장했습니다.');
    } catch (e) {
      toast(e.message, true);
    } finally {
      setSaving(false);
    }
  }

  async function addContact(e) {
    e.preventDefault();
    try {
      await api(`/api/erp/companies/${id}/contacts`, { method: 'POST', body: contact });
      setContact({ name: '', title: '', phone: '', email: '' });
      load();
    } catch (e) {
      toast(e.message, true);
    }
  }

  async function removeContact(k) {
    try {
      await api(`/api/erp/companies/${id}/contacts/${k.id}`, { method: 'DELETE' });
      load();
    } catch (e) {
      toast(e.message, true);
    }
  }

  if (!c || !f) return <Topbar eyebrow="COMPANY" title="불러오는 중…" />;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  return (
    <>
      <Topbar eyebrow="COMPANY" title={c.name}>
        <Link href="/companies" className="btn">
          ← 목록
        </Link>
        <button className="btn btn-primary" form="company-form" disabled={saving}>
          {saving ? '저장 중…' : '저장'}
        </button>
      </Topbar>
      <main>
        <form id="company-form" onSubmit={save} className="grid-2">
          <section className="panel form-grid">
            <h3 className="span-2">기본 정보</h3>
            <label className="field">
              <span>상호 *</span>
              <input value={f.name} onChange={set('name')} required />
            </label>
            <label className="field">
              <span>사업자번호</span>
              <input value={f.bizNo} onChange={set('bizNo')} />
            </label>
            <label className="field">
              <span>구분 (쉼표로 여러 개)</span>
              <input value={f.typeTags} onChange={set('typeTags')} />
            </label>
            <label className="field">
              <span>신고 세목 (쉼표로 여러 개)</span>
              <input value={f.taxItems} onChange={set('taxItems')} />
            </label>
            <label className="field">
              <span>담당 직원</span>
              <select value={f.ownerUserId} onChange={set('ownerUserId')}>
                <option value="">미배정</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>드라이브 폴더 ID</span>
              <input value={f.driveFolderId} onChange={set('driveFolderId')} placeholder="자료 모듈 연동 후 자동 생성" />
            </label>
            <label className="field span-2">
              <span>메모</span>
              <textarea rows={6} value={f.memo} onChange={set('memo')} />
            </label>
          </section>

          <section className="panel form-grid">
            <h3 className="span-2">위하고 연동</h3>
            <label className="field">
              <span>위하고 회사코드</span>
              <input value={f.wehagoCode} onChange={set('wehagoCode')} />
            </label>
            {WEHAGO_FIELDS.map(([k, label]) => (
              <label key={k} className="field">
                <span>{label}</span>
                <input value={f.wehago[k]} onChange={(e) => setF({ ...f, wehago: { ...f.wehago, [k]: e.target.value } })} />
              </label>
            ))}
            <h3 className="span-2">전표처리 설정</h3>
            <label className="check span-2">
              <input type="checkbox" checked={f.noEmployee} onChange={(e) => setF({ ...f, noEmployee: e.target.checked })} />
              직원 없는 개인사업자 (음식점 사용분을 여비교통비로 분류)
            </label>
            <label className="field span-2">
              <span>건별 지정 (JSON, 위하고 건 번호 → 계정·유형)</span>
              <textarea rows={5} className="mono" value={f.overrides} onChange={set('overrides')} spellCheck={false} />
            </label>
          </section>
        </form>

        <div className="grid-2">
          <section className="panel">
            <div className="panel-head">
              <h3>담당자</h3>
            </div>
            {c.contacts.length ? (
              <ul className="list">
                {c.contacts.map((k) => (
                  <li key={k.id} className="row-between">
                    <span>
                      <strong>{k.name}</strong> {k.title && <span className="sub">{k.title}</span>}
                      <div className="sub">{[k.phone, k.email].filter(Boolean).join(' · ')}</div>
                    </span>
                    <button className="btn btn-small" onClick={() => removeContact(k)}>
                      삭제
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="panel-empty">등록된 담당자가 없습니다.</p>
            )}
            <form className="inline-form" onSubmit={addContact}>
              <input placeholder="이름 *" value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} required />
              <input placeholder="직함" value={contact.title} onChange={(e) => setContact({ ...contact, title: e.target.value })} />
              <input placeholder="전화" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} />
              <input placeholder="이메일" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} />
              <button className="btn">추가</button>
            </form>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3>최근 세무 작업</h3>
            </div>
            {c.jobs.length ? (
              <ul className="list">
                {c.jobs.map((j) => (
                  <li key={j.id}>
                    <Link href={`/jobs?id=${j.id}`}>
                      <StatusBadge status={j.status} /> #{j.id} {j.period} <span className="sub">{fmtDateTime(j.createdAt)}</span>
                      {j.result?.summary && <div className="sub">{j.result.summary}</div>}
                      {j.errorMessage && <div className="sub warn-text">{j.errorMessage}</div>}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="panel-empty">아직 작업이 없습니다.</p>
            )}
          </section>
        </div>
      </main>
    </>
  );
}
