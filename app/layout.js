import './globals.css';

export const metadata = {
  title: 'autohago · 수임처 자동화',
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
