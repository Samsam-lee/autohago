'use client';
// ERP 화면 공통: API 호출, 알림, 상단 제목줄, 표시 형식

import { createContext, useCallback, useContext, useState } from 'react';

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && typeof window !== 'undefined') {
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message ?? `오류 ${res.status}`);
  return data;
}

// ---------- 알림 ----------

const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const toast = useCallback((msg, isErr = false) => {
    const id = Math.random();
    setToasts((t) => [...t, { id, msg, isErr }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);
  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <aside className="log" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast${t.isErr ? ' err' : ''}`}>
            {t.msg}
          </div>
        ))}
      </aside>
    </ToastCtx.Provider>
  );
}

// ---------- 화면 틀 ----------

export function Topbar({ eyebrow, title, children }) {
  return (
    <header className="topbar">
      <div className="page-title">
        <span className="eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
      </div>
      <div className="session">{children}</div>
    </header>
  );
}

export function Stat({ label, value, unit, accent }) {
  return (
    <div className={`stat${accent ? ' accent' : ''}`}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">
        {value}
        {unit && <small>{unit}</small>}
      </div>
    </div>
  );
}

// ---------- 표시 형식 ----------

export const fmtBizNo = (n) => {
  const d = String(n ?? '').replace(/\D/g, '');
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` : n ?? '';
};

export const fmtDateTime = (iso) => {
  if (!iso) return '';
  const t = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(t.getMonth() + 1)}.${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`;
};

export const STATUS_LABEL = { pending: '대기', assigned: '배정', running: '진행 중', done: '완료', failed: '오류', canceled: '취소' };

export function StatusBadge({ status }) {
  return <span className={`badge st-${status}`}>{STATUS_LABEL[status] ?? status}</span>;
}

/** 쉼표로 구분한 입력 ↔ 배열 */
export const toList = (s) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
