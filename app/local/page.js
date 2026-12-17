'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

// ---------- 표시 형식 ----------

const fmtBizNo = (n) => {
  const d = String(n ?? '').replace(/\D/g, '');
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` : n ?? '';
};
const fmtMd = (s) => {
  const d = String(s ?? '').replace(/\D/g, '');
  if (d.length === 8) return `${d.slice(4, 6)}.${d.slice(6)}`;
  if (d.length === 4) return `${d.slice(0, 2)}.${d.slice(2)}`;
  return s ?? '';
};
const fmtTime = (iso) => {
  const t = new Date(iso);
  return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')} 기준`;
};

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: opts.body ? { 'content-type': 'application/json' } : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

// 로그인 상태: check | ok | need | login(로그인 창 열림) | wehago(위하고 창 열림)
const PILL = {
  ok: ['pill-ok', '위하고 로그인됨'],
  need: ['pill-warn', '로그인 필요'],
  login: ['pill-wait', '로그인 창 열림'],
  wehago: ['pill-ok', '위하고 창 열림'],
  check: ['pill-wait', '확인 중…'],
};

const FILTERS = [
  ['all', '전체'],
  ['corp', '법인'],
  ['private', '개인'],
];

export default function Home() {
  const [clients, setClients] = useState([]);
  const [selected, setSelected] = useState(() => new Set());
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [tasks, setTasks] = useState([]);
  const [running, setRunning] = useState(null); // 실행 중인 작업 id
  const [login, setLogin] = useState('check');
  const [loading, setLoading] = useState(false);
  const [updated, setUpdated] = useState('');
  // 목록 대신 보여 줄 안내: { text, spinning, loginButton }
  const [notice, setNotice] = useState(null);
  const [toasts, setToasts] = useState([]);

  const loadingRef = useRef(false);
  const watchingRef = useRef(null);
  const clientsRef = useRef(clients);
  clientsRef.current = clients;

  const toast = useCallback((msg, isErr = false) => {
    const id = Math.random();
    setToasts((t) => [...t, { id, msg, isErr }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  // ---------- 수임처 목록 ----------

  /**
   * 수임처 목록을 불러온다.
   * 이미 목록이 있으면 표는 그대로 두고 버튼에만 진행 표시를 한다(새로고침 중에도 계속 볼 수 있게).
   */
  const loadClients = useCallback(
    async ({ refresh = false, quiet = false } = {}) => {
      if (loadingRef.current) {
        if (!quiet) toast('이미 불러오는 중입니다. 잠시만 기다려 주세요.');
        return;
      }
      loadingRef.current = true;
      setLoading(true);
      const hadList = clientsRef.current.length > 0;
      if (!hadList) setNotice({ text: '위하고에서 수임처 목록을 불러오는 중입니다…', spinning: true });
      try {
        const { status, data } = await api(`/api/clients${refresh ? '?refresh=1' : ''}`);
        if (status === 401) {
          setClients([]);
          setLogin('need');
          setNotice({ text: '위하고 로그인이 필요합니다.', loginButton: true });
          return;
        }
        if (status === 409) {
          toast(data.message, true);
          if (!hadList) setNotice({ text: data.message });
          return;
        }
        if (status !== 200) throw new Error(data.message ?? `오류 ${status}`);
        setLogin('ok');
        setNotice(null);
        setClients(data.clients);
        const codes = new Set(data.clients.map((c) => String(c.code)));
        setSelected((s) => new Set([...s].filter((c) => codes.has(c))));
        setUpdated(fmtTime(data.fetchedAt));
        if (refresh && !quiet) toast(`수임처 목록을 새로 불러왔습니다. (${data.clients.length}곳)`);
      } catch (e) {
        toast(`목록을 불러오지 못했습니다: ${e.message}`, true);
        if (!hadList) setNotice({ text: '목록을 불러오지 못했습니다.', sub: e.message });
      } finally {
        loadingRef.current = false;
        setLoading(false);
      }
    },
    [toast]
  );

  /** 위하고 창이 닫힐 때까지 2초마다 확인하고, 닫히면 목록을 다시 불러온다. */
  const watchWindow = useCallback(() => {
    if (watchingRef.current) return;
    watchingRef.current = setInterval(async () => {
      const { data } = await api('/api/status').catch(() => ({ data: {} }));
      if (data.windowOpen) return;
      clearInterval(watchingRef.current);
      watchingRef.current = null;
      setLogin('check');
      loadClients({ refresh: true, quiet: true });
    }, 2000);
  }, [loadClients]);

  /** 사람이 보는 위하고 창(로그인/열기)을 연다. */
  const openWindow = useCallback(
    async (kind) => {
      const { status, data } = await api(kind === 'login' ? '/api/login' : '/api/open-wehago', { method: 'POST', body: '{}' });
      if (status !== 202) {
        toast(data.message ?? `창을 열지 못했습니다 (${status})`, true);
        return;
      }
      setLogin(kind);
      if (kind === 'login') {
        setNotice({ text: '위하고 로그인 창을 열었습니다.', sub: '로그인(2차인증 포함)을 마친 뒤 창을 닫으면 목록을 불러옵니다.', spinning: true });
      } else {
        toast('위하고 창을 열었습니다. 창을 닫으면 목록 새로고침을 다시 쓸 수 있습니다.');
      }
      watchWindow();
    },
    [toast, watchWindow]
  );

  // ---------- 시작 ----------

  useEffect(() => {
    (async () => {
      const { data } = await api('/api/status');
      setTasks(data.tasks ?? []);
      if (data.windowOpen) {
        setLogin(data.windowOpen);
        setNotice({ text: '위하고 창이 열려 있습니다. 창을 닫으면 목록을 불러옵니다.', spinning: true });
        watchWindow();
      } else {
        loadClients();
      }
    })();
    return () => clearInterval(watchingRef.current);
  }, [loadClients, watchWindow]);

  // ---------- 검색·필터 ----------

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return clients.filter((c) => {
      if (filter === 'corp' && c.isPrivate) return false;
      if (filter === 'private' && !c.isPrivate) return false;
      if (!q) return true;
      return (
        String(c.name ?? '').toLowerCase().includes(q) ||
        String(c.ceo ?? '').toLowerCase().includes(q) ||
        (qDigits.length >= 3 && String(c.bizNo ?? '').replace(/\D/g, '').includes(qDigits))
      );
    });
  }, [clients, filter, query]);

  const allSel = visible.length > 0 && visible.every((c) => selected.has(String(c.code)));
  const someSel = !allSel && visible.some((c) => selected.has(String(c.code)));
  const checkAllRef = useRef(null);
  useEffect(() => {
    if (checkAllRef.current) checkAllRef.current.indeterminate = someSel;
  }, [someSel]);

  const toggle = (code) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(code) ? n.delete(code) : n.add(code);
      return n;
    });
  const toggleAll = (on) =>
    setSelected((s) => {
      const n = new Set(s);
      for (const c of visible) on ? n.add(String(c.code)) : n.delete(String(c.code));
      return n;
    });

  async function runTask(taskId) {
    const name = tasks.find((t) => t.id === taskId)?.name ?? taskId;
    setRunning(taskId);
    try {
      if (tasks.find((t) => t.id === taskId)?.ready) toast(`${name} 시작 (${selected.size}곳)`);
      const { status, data } = await api('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({ task: taskId, clients: [...selected] }),
      });
      for (const r of data.results ?? []) toast(r.message, !r.ok);
      toast(data.message ?? `처리됨 (${status})`, status >= 400 && status !== 501);
    } finally {
      setRunning(null);
    }
  }

  // ---------- 화면 ----------

  const windowOpen = login === 'login' || login === 'wehago';
  const [pillCls, pillText] = PILL[login] ?? PILL.check;
  const emptyMsg =
    notice ?? (visible.length === 0 ? { text: clients.length ? '검색 결과가 없습니다.' : '담당 수임처가 없습니다.' } : null);

  const corpCount = clients.filter((c) => !c.isPrivate).length;

  return (
    <>
      <aside className="sidebar">
        <div className="brand">
          <span className="logo">a</span>
          <div>
            <h1>autohago</h1>
            <p>세무 업무 자동화 ERP</p>
          </div>
        </div>
        <div className="nav-label">업무</div>
        <nav className="nav">
          <button className="nav-item on">수임처</button>
          {tasks.map((t) => (
            <button key={t.id} className="nav-item" disabled={!t.ready} title={t.ready ? '' : '준비 중입니다'}>
              {t.name.replace(/ 자동화$/, '')}
              {!t.ready && <span className="soon">준비 중</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          이 PC의 위하고 계정으로
          <br />
          작업합니다.
          <br />
          <a className="foot-link" href="/">← ERP로 돌아가기</a>
        </div>
      </aside>

      <div className="shell">
      <header className="topbar">
        <div className="page-title">
          <span className="eyebrow">CLIENTS</span>
          <h2>담당 수임처</h2>
        </div>
        <div className="session">
          <span className={`pill ${pillCls}`}>{pillText}</span>
          {login === 'need' ? (
            <button className="btn" onClick={() => openWindow('login')}>
              위하고 로그인
            </button>
          ) : (
            <button className="btn" disabled={windowOpen} onClick={() => openWindow('wehago')} title="로그인된 위하고 화면을 새 창으로 엽니다">
              위하고 열기 ↗
            </button>
          )}
          <button
            className="btn"
            disabled={loading || windowOpen}
            onClick={() => loadClients({ refresh: true })}
            title="위하고에서 수임처 목록을 다시 불러옵니다"
          >
            {loading ? (
              <>
                <span className="spinner" />
                불러오는 중…
              </>
            ) : (
              '목록 새로고침'
            )}
          </button>
        </div>
      </header>

      <main>
        <section className="stats">
          <div className="stat accent">
            <div className="stat-label">전체 수임처</div>
            <div className="stat-value">
              {clients.length}
              <small>곳</small>
            </div>
          </div>
          <div className="stat">
            <div className="stat-label">법인</div>
            <div className="stat-value">
              {corpCount}
              <small>곳</small>
            </div>
          </div>
          <div className="stat">
            <div className="stat-label">개인</div>
            <div className="stat-value">
              {clients.length - corpCount}
              <small>곳</small>
            </div>
          </div>
          <div className="stat">
            <div className="stat-label">선택</div>
            <div className="stat-value">
              {selected.size}
              <small>곳</small>
            </div>
          </div>
        </section>

        <section className="toolbar">
          <input
            className="search"
            type="search"
            placeholder="상호, 사업자번호, 대표자로 검색"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="seg" role="radiogroup" aria-label="사업자 구분">
            {FILTERS.map(([id, label]) => (
              <button key={id} className={filter === id ? 'on' : ''} onClick={() => setFilter(id)}>
                {label}
              </button>
            ))}
          </div>
          <span className="count">{clients.length ? `${visible.length} / ${clients.length}곳` : ''}</span>
          <span className="count updated">{updated}</span>
        </section>

        <section className="table-wrap">
          <table>
            <thead>
              <tr>
                <th className="chk">
                  <input ref={checkAllRef} type="checkbox" aria-label="전체 선택" checked={allSel} onChange={(e) => toggleAll(e.target.checked)} />
                </th>
                <th>상호</th>
                <th>사업자번호</th>
                <th>대표자</th>
                <th>구분</th>
                <th>업태 · 종목</th>
                <th>회계기간</th>
                <th>태그</th>
              </tr>
            </thead>
            <tbody>
              {!notice &&
                visible.map((c) => {
                  const code = String(c.code);
                  const sel = selected.has(code);
                  const fiscal = c.fiscalBegin || c.fiscalEnd ? `${fmtMd(c.fiscalBegin)} ~ ${fmtMd(c.fiscalEnd)}` : '';
                  return (
                    <tr key={code} className={sel ? 'sel' : ''} onClick={() => toggle(code)}>
                      <td className="chk">
                        <input type="checkbox" checked={sel} readOnly aria-label={`${c.name} 선택`} />
                      </td>
                      <td className="name">{c.name}</td>
                      <td className="mono nowrap">{fmtBizNo(c.bizNo)}</td>
                      <td className="nowrap">{c.ceo}</td>
                      <td className="nowrap">
                        <span className={`kind ${c.isPrivate ? 'kind-private' : 'kind-corp'}`}>{c.isPrivate ? '개인' : '법인'}</span>
                      </td>
                      <td>
                        {c.bizCond}
                        <div className="sub">{c.item}</div>
                      </td>
                      <td className="mono sub nowrap">{fiscal}</td>
                      <td>{c.tags ? <span className="tag">{c.tags}</span> : null}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
          {emptyMsg && (
            <div className="empty">
              {emptyMsg.spinning && <span className="spinner" />}
              {emptyMsg.text}
              {emptyMsg.sub && <div className="sub">{emptyMsg.sub}</div>}
              {emptyMsg.loginButton && (
                <div>
                  <button className="btn btn-primary" onClick={() => openWindow('login')}>
                    위하고 로그인
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </main>
      </div>

      <footer className="actionbar">
        <div className="selected">
          <strong>{selected.size}</strong>곳 선택
        </div>
        <div className="tasks">
          {tasks.map((t) => (
            <button key={t.id} className="btn btn-primary" disabled={!t.ready || !selected.size || running} onClick={() => runTask(t.id)}>
              {running === t.id ? `${t.name} 중…` : t.name}
              {!t.ready && <span className="soon">준비 중</span>}
            </button>
          ))}
        </div>
      </footer>

      <aside className="log" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast${t.isErr ? ' err' : ''}`}>
            {t.msg}
          </div>
        ))}
      </aside>
    </>
  );
}
