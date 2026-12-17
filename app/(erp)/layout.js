// ERP 화면 공통 틀: 로그인 확인 후 왼쪽 메뉴와 함께 보여 준다.
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { userFromSession, SESSION_COOKIE } from '../../src/erp/auth.js';
import Shell from './Shell.js';

export const dynamic = 'force-dynamic';

export default async function ErpLayout({ children }) {
  const user = userFromSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!user) redirect('/login');
  return <Shell user={user}>{children}</Shell>;
}
