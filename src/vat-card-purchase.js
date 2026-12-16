// 부가세: 신용카드 매입 미처리 건 분류 (유형: 카과/일반, 차변 계정과목)
//
// 실행
//   node src/vat-card-purchase.js <회사설정.json>            미리보기만 (위하고 데이터 변경 없음)
//   node src/vat-card-purchase.js <회사설정.json> --apply    분류 결과를 위하고에 저장
//   node src/vat-card-purchase.js <회사설정.json> --slip     분류가 끝난 건(규칙 적용 건)만 전표처리
//
// 회사설정.json 예: {"cno":1234567,"ccode":"biz...","userId":"아이디","gisu":1,"ymInsa":2026,"cnoTaxnum":123456,
//                   "from":"20260101","to":"20261231","noEmployee":true}
//
// 분류 규칙 (대표 지시, 2026-12-16)
//  1. 가맹점이 간이·면세면 유형을 일반으로, 알맞은 차변 지정
//  2. 그 외는 카과
//  3. 음식점: 직원 없는 개인사업자는 여비교통비 (직원 있으면 복리후생비)
//  4. 병원·약국·뽑기·PC방 등: 접대비, 일반
//  5. 주유소·교통·티머니: 여비교통비, 일반
//  6. 편의점·백화점·마트 등: 소모품비, 카과
//  근거: 부가가치세법 제46조제3항, 같은 법 시행령 제88조제5항
//        (간이과세자 영수증 발급분, 여객운송업, 입장권 발행 사업, 목욕·이발·미용업은 카드 매입세액공제 제외)
//  규칙에 안 걸리면 '확인 필요'로 두고 건드리지 않는다.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { connectWehago, call } from './wehago-api.js';

const ACCT = { 여비교통비: '81200', 접대비: '81300', 소모품비: '83000', 지급수수료: '83100', 복리후생비: '81100' };
const TY = { 카과: 57, 일반: 3 };
const TY_NAME = { 57: '카과', 3: '일반' };

const has = (s, re) => re.test(s ?? '');
const FOOD = /음식|한식|중식|일식|양식|분식|치킨|피자|햄버거|버거|파스타|제과|베이커리|빵|커피|카페|휴게음식|반찬|도시락|호두과자|아이스크림|도넛|주점|포차|김밥|국수|고기|횟집|수산물/;
const ENTERTAIN = /병원|의원|약국|양약|한약|게임장|오락|뽑기|PC방|피시방|노래|공연|콘서트|사우나|목욕|찜질|스크린|볼링|당구|골프연습/i;
const TRANSPORT = /주유|충전소|교통카드|티머니|택시|철도|버스|지하철|고속도로|휴게소|주차|여객|항공|모빌리티|하이패스|코레일/;
const SUPPLIES = /편의점|백화점|할인점|마트|슈퍼|다이소|종합\s*소매|생활용품|문구|자동차용품|철물/;
const PG = /결제대행|PG|전자지급|금융\s*지원|부가통신|페이/;
// 업종명보다 가맹점명이 더 확실한 경우
const NAME_RULES = [
  [/티머니|아이엠유페이|코레일|한국철도/, 'transport'],
  [/이마트|홈플러스|롯데마트|다이소|백화점|신세계|현대백화점|GS25|지에스|씨유|CU|세븐일레븐|이마트24/i, 'supplies'],
];

function classify(r, { noEmployee, overrides = {} }) {
  // 대표가 건별로 지정한 처리 (회사설정.json 의 overrides: {"sq_sbook": {"acct":"지급수수료","ty":"카과"}})
  const o = overrides[r.sq_sbook];
  if (o) return { 간이: false, 면세: false, why: '건별 지정', acct: o.acct, ty: o.ty };
  const text = `${r.nm_trade} ${r.bizcate}`;
  let kind = NAME_RULES.find(([re]) => re.test(r.nm_trade))?.[1];
  if (!kind) {
    if (has(r.bizcate, ENTERTAIN)) kind = 'entertain';
    else if (has(r.bizcate, TRANSPORT)) kind = 'transport';
    else if (has(r.bizcate, SUPPLIES)) kind = 'supplies';
    else if (has(r.bizcate, FOOD) || has(r.nm_trade, FOOD)) kind = 'food';
    else if (has(r.bizcate, PG)) kind = 'pg';
    else if (has(text, ENTERTAIN)) kind = 'entertain';
    else if (has(text, TRANSPORT)) kind = 'transport';
  }
  // 가맹점 구분 ty_biz: 1 일반(법인) · 2 일반(개인) · 3 간이 · 4 면세
  const simple = Number(r.ty_biz) === 3;
  const exempt = Number(r.ty_biz) === 4 || Number(r.freetax) === 1;
  const base = { 간이: simple, 면세: exempt };
  switch (kind) {
    case 'entertain':
      return { ...base, why: '병원·약국·오락 등', acct: '접대비', ty: '일반' };
    case 'transport':
      return { ...base, why: '교통', acct: '여비교통비', ty: '일반' };
    case 'supplies':
      return { ...base, why: '편의점·마트·백화점', acct: '소모품비', ty: simple || exempt ? '일반' : '카과' };
    case 'food':
      return { ...base, why: '음식', acct: noEmployee ? '여비교통비' : '복리후생비', ty: simple || exempt ? '일반' : '카과' };
    case 'pg':
      return { ...base, why: '결제대행(PG)', acct: '지급수수료', ty: simple || exempt ? '일반' : '카과' };
    default:
      return null;
  }
}

/**
 * 전표처리 (화면의 '전표처리' 버튼과 같은 순서, 2026-12-16 녹화로 확인)
 * 1) 마감 확인 2) 처리 대상 집계 3) 검증 4) 전표 생성(100건씩, 마지막 묶음에 전체 건수)
 */
async function makeSlips(session, conf, rows, log = console.log) {
  if (!rows.length) return log('전표처리할 건이 없습니다.');
  const sq = rows.map((r) => r.sq_sbook).join(',');
  const ty = rows.map(() => '6').join(',');

  const [close] = await call(session, conf, 'POST', '/smarta/common/transslip/check-close/', {
    da_sbooks: rows.map((r) => r.da_sbook).join(','),
  });
  if (Number(close?.ty_dayclosing) !== 0 || Number(close?.ty_eaf) !== 0) {
    throw new Error(`마감된 기간이 있어 중단합니다: ${JSON.stringify(close)}`);
  }

  const sum = await call(session, conf, 'PUT', '/smarta/saac0106/slip/6/', { ty_trades: ty, sq_sbooks: sq });
  const s = sum.result1?.[0] ?? {};
  // state_1_cnt: 카과(매입매출전표) 건수, state_1_cnt1: 일반(일반전표) 건수
  log(`전표처리 대상: 카과 ${s.state_1_cnt ?? 0}건(공급가 ${s.state_1_mn_mnam ?? 0}, 부가세 ${s.state_1_mn_vat ?? 0}) · 일반 ${s.state_1_cnt1 ?? 0}건`);

  const ver = await call(session, conf, 'PUT', '/smarta/common/verification/statement/', {
    da_start: conf.from,
    da_end: conf.to,
    ty_trade: '6',
    is_fix: '0',
    is_send: '1',
    ty_trades: ty,
    sq_sbooks: sq,
    opt_list: '1',
    dn_trade: '6',
  });
  if (ver.sq_sbooks || ver.grp_1?.length) throw new Error(`검증에서 문제 건이 나와 중단합니다: ${JSON.stringify(ver).slice(0, 500)}`);

  const ids = rows.map((r) => r.sq_sbook);
  const chunks = [];
  for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
  for (const [i, chunk] of chunks.entries()) {
    const last = i === chunks.length - 1;
    const res = await call(session, conf, 'POST', '/smarta/saac0106/slip/6/', {
      id_insert: conf.userId,
      bungae_yn: '0',
      no_recommend_yn: '0',
      param: '[]',
      del_send_yn: '0',
      del_bungae_yn: '0',
      ty_trades: chunk.map(() => '6').join(','),
      sq_sbooks: chunk.join(','),
      ...(last ? { cnt_record: String(ids.length) } : {}),
      order: String(i + 1),
    });
    const made = (res.ret_data3?.[0]?.guid ?? '').split(',').filter(Boolean).length;
    log(`묶음 ${i + 1}/${chunks.length}: ${chunk.length}건 요청 → 전표 ${made}건 생성 (${res.ret_data1 ?? '응답 확인 필요'})`);
  }
}

// ---- 실행 (웹 화면 '전표처리' 버튼과 CLI 공용) ----

/** 미처리 목록을 읽어 분류 계획을 만든다 */
export async function planCardPurchase(session, conf) {
  const rows =
    (await call(session, conf, 'POST', '/smarta/saac0105/6/', { dt_from: conf.from, dt_to: conf.to, ty_jungstat: '1,5,6', is_fix: '0' })).data ?? [];
  const plan = [];
  const unknown = [];
  for (const r of rows) {
    const c = classify(r, conf);
    if (!c) {
      unknown.push(r);
      continue;
    }
    const wantAcct = ACCT[c.acct];
    const wantTy = TY[c.ty];
    plan.push({ r, c, wantAcct, wantTy, needAcct: r.cd_acctit_cha !== wantAcct, needTy: Number(r.ty_mth2) !== wantTy });
  }
  const changes = plan.filter((p) => p.needAcct || p.needTy);
  const logFile = path.join('logs', `vat-card-${conf.cno}-${Date.now()}.json`);
  fs.mkdirSync('logs', { recursive: true });
  fs.writeFileSync(
    logFile,
    JSON.stringify(
      plan.map((p) => ({ sq: p.r.sq_sbook, trade: p.r.nm_trade, before: { acct: p.r.cd_acctit_cha, ty: p.r.ty_mth2 }, after: { acct: p.wantAcct, ty: p.wantTy } })),
      null,
      1
    )
  );
  return { rows, plan, changes, unknown, logFile };
}

/** 분류 계획을 위하고에 저장하고 다시 읽어 확인한다. 반영 안 된 건 수를 돌려준다. */
export async function applyCardPurchase(session, conf, { plan, changes }) {
  for (const p of changes) {
    const { r } = p;
    // 화면에서 하는 순서와 같게: 유형 → 계정과목
    if (p.needTy) {
      await call(session, conf, 'PUT', `/smarta/saac0105/6/${r.sq_sbook}/`, {
        ty_mth2: String(p.wantTy),
        mn_mnam: String(r.mn_mnam),
        mn_vat: String(r.mn_vat),
        mn_service: r.mn_service == null ? '' : String(r.mn_service),
        ty_addtax: '0',
      });
    }
    if (p.needAcct) {
      await call(session, conf, 'PUT', `/smarta/saac0105/6/${r.sq_sbook}/`, { cd_acctit_cha: p.wantAcct, ty_addtax: '0' });
    }
  }
  const after =
    (await call(session, conf, 'POST', '/smarta/saac0105/6/', { dt_from: conf.from, dt_to: conf.to, ty_jungstat: '1,5,6', is_fix: '0' })).data ?? [];
  const bySq = new Map(after.map((r) => [r.sq_sbook, r]));
  return plan.filter((p) => {
    const a = bySq.get(p.r.sq_sbook);
    return a && (a.cd_acctit_cha !== p.wantAcct || Number(a.ty_mth2) !== p.wantTy);
  }).length;
}

/**
 * 웹 화면 '전표처리': 분류 저장 → 전표처리를 한 번에. 규칙에 안 걸리는 건은 남겨 둔다.
 * 돌려주는 값: { total, slipped, unknown: [{date, trade, amount}] }
 */
export async function runCardPurchaseSlip(session, conf, log = () => {}) {
  const p1 = await planCardPurchase(session, conf);
  log(`미처리 ${p1.rows.length}건 · 규칙 적용 ${p1.plan.length}건 · 변경 ${p1.changes.length}건 · 확인 필요 ${p1.unknown.length}건`);
  const bad = await applyCardPurchase(session, conf, p1);
  if (bad) throw new Error(`분류 저장 후 확인 실패 ${bad}건. 전표처리는 하지 않았습니다.`);
  const p2 = await planCardPurchase(session, conf);
  if (p2.changes.length) throw new Error(`분류가 안 끝난 건 ${p2.changes.length}건. 전표처리는 하지 않았습니다.`);
  await makeSlips(session, conf, p2.plan.map((p) => p.r), log);
  return {
    total: p1.rows.length,
    slipped: p2.plan.length,
    unknown: p2.unknown.map((r) => ({ date: r.da_sbook, trade: r.nm_trade, amount: r.mn_total })),
  };
}

const BOM = String.fromCharCode(0xfeff);
export function readCompanyConf(file) {
  const text = fs.readFileSync(file, 'utf8');
  return JSON.parse(text.startsWith(BOM) ? text.slice(1) : text); // 메모장 저장 BOM 허용
}

// ---- CLI ----
const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const [confPath, flag] = process.argv.slice(2);
  if (!confPath) {
    console.error('사용법: node src/vat-card-purchase.js <회사설정.json> [--apply | --slip]');
    process.exit(1);
  }
  const conf = readCompanyConf(confPath);
  const session = await connectWehago();
  try {
    const p = await planCardPurchase(session, conf);
    console.log(`미처리 ${p.rows.length}건 · 규칙 적용 ${p.plan.length}건 (변경 필요 ${p.changes.length}건) · 확인 필요 ${p.unknown.length}건\n`);
    for (const { r, c, needAcct, needTy } of p.plan) {
      const tag = [c.간이 && '간이', c.면세 && '면세'].filter(Boolean).join(',');
      console.log(
        `[${needAcct || needTy ? '변경' : '유지'}] ${r.da_sbook} ${r.nm_trade} (${r.bizcate}${tag ? ' / ' + tag : ''}) ${r.mn_total}원 : ` +
          `${r.nm_acctit_cha}/${TY_NAME[r.ty_mth2] ?? r.ty_mth2} → ${c.acct}/${c.ty}  · ${c.why}`
      );
    }
    if (p.unknown.length) {
      console.log('\n확인 필요 (건드리지 않음):');
      for (const r of p.unknown) console.log(`  ${r.da_sbook} ${r.nm_trade} (${r.bizcate}) ${r.mn_total}원 현재 ${r.nm_acctit_cha}`);
    }
    console.log(`\n계획 저장: ${p.logFile}`);

    if (flag === '--slip') {
      if (p.changes.length) throw new Error(`분류가 안 끝난 건이 ${p.changes.length}건 있습니다. 먼저 --apply 하세요.`);
      await makeSlips(session, conf, p.plan.map((x) => x.r), console.log);
    } else if (flag === '--apply') {
      const bad = await applyCardPurchase(session, conf, p);
      console.log(`저장 완료 ${p.changes.length}건`);
      console.log(bad ? `확인 실패 ${bad}건` : '재조회 결과 모두 반영됨');
    } else {
      console.log('미리보기입니다. 저장하려면 --apply 를 붙여 실행하세요.');
    }
  } finally {
    await session.close();
  }
}
