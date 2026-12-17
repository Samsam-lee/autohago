// 세무 작업 종류와 기간 표기. 서버(작업 생성 검증)와 실행기(실행 기간 계산)가 함께 쓴다.

export const JOB_TYPES = [
  { id: 'voucher', name: '전표처리', ready: true },
  { id: 'withholding', name: '원천세', ready: false },
  { id: 'vat', name: '부가세신고', ready: false },
  { id: 'income', name: '종합소득세', ready: false },
  { id: 'settlement', name: '결산', ready: false },
  { id: 'corporate', name: '법인세', ready: false },
];

export const JOB_STATUS = {
  pending: '대기',
  assigned: '배정',
  running: '진행 중',
  done: '완료',
  failed: '오류',
  canceled: '취소',
};

const pad = (n) => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/**
 * 기간 표기 → 시작·끝 날짜(YYYYMMDD).
 *   2026        연간
 *   2026-H1     부가세 1기(1~6월), 2026-H2 2기(7~12월)
 *   2026-Q3     분기
 *   2026-11     월
 * 형식이 틀리면 null.
 */
export function parsePeriod(p) {
  const s = String(p ?? '').trim().toUpperCase();
  let m;
  const range = (y, m1, m2) => ({ from: `${y}${pad(m1)}01`, to: `${y}${pad(m2)}${lastDay(y, m2)}` });
  if ((m = /^(\d{4})$/.exec(s))) return range(+m[1], 1, 12);
  if ((m = /^(\d{4})-H([12])$/.exec(s))) return m[2] === '1' ? range(+m[1], 1, 6) : range(+m[1], 7, 12);
  if ((m = /^(\d{4})-Q([1-4])$/.exec(s))) return range(+m[1], m[2] * 3 - 2, m[2] * 3);
  if ((m = /^(\d{4})-(\d{2})$/.exec(s)) && +m[2] >= 1 && +m[2] <= 12) return range(+m[1], +m[2], +m[2]);
  return null;
}
