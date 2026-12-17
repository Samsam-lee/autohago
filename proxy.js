// 모든 요청 앞단 검사
// 1) Host 확인(DNS 리바인딩 방지): localhost·127.0.0.1과 .env ERP_HOSTS에 적은 도메인만 받는다.
// 2) 위하고 로컬 기능(이 PC의 Chrome을 띄우는 화면·API)은 localhost로 접속했을 때만 쓸 수 있다.
//    서버에 올렸을 때 외부에서 서버 PC의 Chrome을 띄우지 못하게 막는다.
// 3) ERP 화면은 로그인 쿠키가 없으면 로그인 화면으로 보낸다. 쿠키가 유효한지는 각 화면·API가 다시 확인한다.
import { NextResponse } from 'next/server';

const LOCAL_HOSTS = ['localhost', '127.0.0.1'];
const LOCAL_ONLY = ['/local', '/api/clients', '/api/login', '/api/open-wehago', '/api/status', '/api/tasks'];
const PUBLIC = ['/login', '/api/', '/_next/', '/icon.svg', '/favicon.ico'];

const under = (path, prefixes) => prefixes.some((p) => path === p || path.startsWith(p.endsWith('/') ? p : `${p}/`));

export function proxy(req) {
  const host = (req.headers.get('host') ?? '').replace(/:\d+$/, '').toLowerCase();
  const allowed = [...LOCAL_HOSTS, ...(process.env.ERP_HOSTS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)];
  if (!allowed.includes(host)) return new NextResponse('Forbidden', { status: 403 });

  const path = req.nextUrl.pathname;
  if (under(path, LOCAL_ONLY)) {
    if (!LOCAL_HOSTS.includes(host)) return new NextResponse('이 기능은 위하고가 설치된 PC에서 localhost로 접속했을 때만 쓸 수 있습니다.', { status: 403 });
    return NextResponse.next();
  }
  if (!under(path, PUBLIC) && !req.cookies.get('erp_session')) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.search = path === '/' ? '' : `?next=${encodeURIComponent(path)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}
