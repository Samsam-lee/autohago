'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, Topbar, fmtDateTime, useToast } from '../ui.js';

export default function Runners() {
  const toast = useToast();
  const [runners, setRunners] = useState([]);
  const [pcName, setPcName] = useState('');
  const [issued, setIssued] = useState(null); // 방금 발급한 토큰(한 번만 보여 줌)

  const load = useCallback(async () => {
    try {
      setRunners((await api('/api/erp/runners')).runners);
    } catch (e) {
      toast(e.message, true);
    }
  }, [toast]);
  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  async function issue(e) {
    e.preventDefault();
    try {
      const r = await api('/api/erp/runners', { method: 'POST', body: { pcName } });
      setIssued({ ...r, pcName });
      setPcName('');
      load();
    } catch (e) {
      toast(e.message, true);
    }
  }

  async function revoke(r) {
    try {
      await api(`/api/erp/runners/${r.id}`, { method: 'DELETE' });
      toast(`${r.pcName} 실행기 토큰을 폐기했습니다.`);
      load();
    } catch (e) {
      toast(e.message, true);
    }
  }

  const server = typeof window === 'undefined' ? '' : window.location.origin;

  return (
    <>
      <Topbar eyebrow="TAX AUTOMATION" title="실행기" />
      <main>
        <section className="panel">
          <div className="panel-head">
            <h3>실행기 연결하기</h3>
          </div>
          <p className="help">
            실행기는 위하고에 로그인된 직원 PC에서 돌아가며, 서버에서 내게 배정된 작업을 가져가 실행합니다. 공동인증서와 위하고 비밀번호는 서버로
            보내지 않습니다.
          </p>
          <form className="inline-form" onSubmit={issue}>
            <input placeholder="PC 이름 (예: 이세무-사무실)" value={pcName} onChange={(e) => setPcName(e.target.value)} required />
            <button className="btn btn-primary">토큰 발급</button>
          </form>
          {issued && (
            <div className="token-box">
              <p>
                <strong>{issued.pcName}</strong>용 토큰입니다. <strong>지금 한 번만 보입니다.</strong> 그 PC의 autohago 폴더 <code>.env</code>에 아래 두 줄을
                넣고 <code>npm run runner</code>를 실행하세요.
              </p>
              <pre className="logbox">{`RUNNER_SERVER=${server}\nRUNNER_TOKEN=${issued.token}`}</pre>
              <button className="btn btn-small" onClick={() => setIssued(null)}>
                넣었습니다, 닫기
              </button>
            </div>
          )}
        </section>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>PC 이름</th>
                <th>직원</th>
                <th>상태</th>
                <th>마지막 연결</th>
                <th>버전</th>
                <th>발급</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {runners.map((r) => (
                <tr key={r.id} className="static">
                  <td className="name">{r.pcName}</td>
                  <td>{r.userName}</td>
                  <td>
                    {r.revoked ? (
                      <span className="badge st-canceled">폐기됨</span>
                    ) : r.online ? (
                      <span className="badge st-done">연결됨</span>
                    ) : (
                      <span className="badge st-pending">꺼짐</span>
                    )}
                  </td>
                  <td className="sub">{fmtDateTime(r.lastSeenAt) || '한 번도 연결 안 됨'}</td>
                  <td className="sub mono">{r.version}</td>
                  <td className="sub">{fmtDateTime(r.createdAt)}</td>
                  <td>
                    {!r.revoked && (
                      <button className="btn btn-small" onClick={() => revoke(r)}>
                        폐기
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!runners.length && <div className="empty">등록된 실행기가 없습니다.</div>}
        </div>
      </main>
    </>
  );
}
