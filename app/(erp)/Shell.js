'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ToastProvider } from './ui.js';

// 메뉴. href가 없으면 준비 중(비활성)
const NAV = [
  {
    label: 'ERP',
    items: [
      { href: '/', name: '대시보드' },
      { href: '/companies', name: '거래처' },
      { name: '일정' },
      { name: '자료' },
      { name: '명함' },
      { name: '세금계산서' },
    ],
  },
  {
    label: '세무 자동화',
    items: [
      { href: '/jobs', name: '작업 현황' },
      { href: '/runners', name: '실행기' },
      { href: '/local', name: '내 PC 위하고', localOnly: true },
    ],
  },
];

export default function Shell({ user, children }) {
  const path = usePathname();
  // 위하고 로컬 화면은 이 PC(localhost)로 접속했을 때만 메뉴에 보인다
  const [isLocal, setIsLocal] = useState(false);
  useEffect(() => setIsLocal(['localhost', '127.0.0.1'].includes(window.location.hostname)), []);

  const active = (href) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.href = '/login';
  }

  return (
    <ToastProvider>
      <aside className="sidebar">
        <div className="brand">
          <span className="logo">a</span>
          <div>
            <h1>autohago</h1>
            <p>세무 업무 자동화 ERP</p>
          </div>
        </div>
        {NAV.map((g) => (
          <div key={g.label}>
            <div className="nav-label">{g.label}</div>
            <nav className="nav">
              {g.items
                .filter((it) => !it.localOnly || isLocal)
                .map((it) =>
                  it.href ? (
                    <Link key={it.name} href={it.href} className={`nav-item${active(it.href) ? ' on' : ''}`}>
                      {it.name}
                    </Link>
                  ) : (
                    <button key={it.name} className="nav-item" disabled title="준비 중입니다">
                      {it.name}
                      <span className="soon">준비 중</span>
                    </button>
                  )
                )}
            </nav>
          </div>
        ))}
        <div className="sidebar-foot">
          <strong className="foot-user">{user.name}</strong> · {user.role === 'admin' ? '관리자' : '직원'}
          <br />
          <button className="foot-link" onClick={logout}>
            로그아웃
          </button>
        </div>
      </aside>
      <div className="shell">{children}</div>
    </ToastProvider>
  );
}
