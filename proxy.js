// 다른 사이트가 이 서버를 이용하지 못하도록 Host 확인(DNS 리바인딩 방지).
// 서버는 127.0.0.1에만 열리지만, 브라우저가 다른 도메인 이름으로 이 PC에 붙는 경우를 막는다.
import { NextResponse } from 'next/server';

export function proxy(req) {
  const host = (req.headers.get('host') ?? '').replace(/:\d+$/, '');
  if (!['localhost', '127.0.0.1'].includes(host)) return new NextResponse('Forbidden', { status: 403 });
  return NextResponse.next();
}
