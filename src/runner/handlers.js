// 작업 종류별 실행 함수. 형태: async ({ job, company, from, to, wehago, log }) => 결과 요약(JSON)
// wehago: () => Promise<{ session }>  필요할 때만 위하고를 연다(로그인 확인·자동 로그인 포함).
//
// 새 세목을 추가하려면 여기 함수 하나를 더하고 src/erp/jobs-def.js에서 ready: true로 바꾼다.

import { runCardPurchaseSlip } from '../vat-card-purchase.js';

/** ERP 거래처 정보 → 기존 전표처리 스크립트의 회사 설정 형식 */
function slipConf(company, from, to) {
  const w = company.wehago ?? {};
  const missing = ['cno', 'ccode', 'gisu', 'ymInsa', 'cnoTaxnum'].filter((k) => w[k] == null || w[k] === '');
  if (missing.length) throw new Error(`거래처의 위하고 회계 정보가 비어 있습니다: ${missing.join(', ')}`);
  const userId = w.userId || process.env.WEHAGO_ID;
  if (!userId) throw new Error('위하고 사용자 아이디가 없습니다. 거래처 정보나 실행기 PC의 .env(WEHAGO_ID)에 적어 주세요.');
  return {
    name: company.name,
    cno: w.cno,
    ccode: w.ccode,
    userId,
    gisu: w.gisu,
    ymInsa: w.ymInsa,
    cnoTaxnum: w.cnoTaxnum,
    from,
    to,
    noEmployee: company.slipRules?.noEmployee ?? false,
    overrides: company.slipRules?.overrides ?? {},
  };
}

export const HANDLERS = {
  /** 전표처리 (현재: 신용카드 매입 분류 → 전표처리) */
  async voucher({ company, from, to, wehago, log }) {
    const conf = slipConf(company, from, to);
    const { session } = await wehago();
    const r = await runCardPurchaseSlip(session, conf, log);
    if (r.unknown.length) log(`확인 필요 ${r.unknown.length}건은 전표처리하지 않았습니다.`, 'warn');
    return {
      summary: `신용카드 매입 ${r.slipped}건 전표처리${r.unknown.length ? `, 확인 필요 ${r.unknown.length}건` : ''}`,
      cardPurchase: r,
    };
  },
};
