/** @type {import('next').NextConfig} */
export default {
  // Playwright·메일 라이브러리는 번들하지 않고 node_modules에서 그대로 불러온다
  serverExternalPackages: ['playwright', 'playwright-core', 'imapflow', 'mailparser'],
  devIndicators: false,
};
