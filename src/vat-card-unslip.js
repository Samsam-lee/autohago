// 부가세: 신용카드 매입 전표처리 취소 (전표 삭제 → 카드 자료를 다시 전표확정 상태로)
//
// 실행
//   node src/vat-card-unslip.js <회사설정.json> <sq_sbook,sq_sbook,...>           미리보기
//   node src/vat-card-unslip.js <회사설정.json> <sq_sbook,sq_sbook,...> --apply   실제 삭제
//
// 화면에서 하는 순서와 같다 (2026-12-16 녹화로 확인)
//  1) 일반전표입력(sabk0102)에서 해당 전표 줄(차변·대변) 삭제: chk_fund_data 확인 후 DELETE
//  2) 신용카드 매입 화면에서 전표상태를 '전표확정'(ty_jungstat=1)으로 되돌림
// 카드 자료 1건당 전표 줄이 정확히 2줄(같은 날짜·전표번호)로 찾아지지 않으면 아무것도 지우지 않는다.

import fs from 'node:fs';
import { connectWehago, call } from './wehago-api.js';

const [confPath, idsArg, flag] = process.argv.slice(2);
if (!confPath || !idsArg) {
  console.error('사용법: node src/vat-card-unslip.js <회사설정.json> <sq_sbook,...> [--apply]');
  process.exit(1);
}
const conf = JSON.parse(fs.readFileSync(confPath, 'utf8').replace(/^﻿/, '')); // 메모장 저장 BOM 허용
const ids = idsArg.split(',').map(Number);
const session = await connectWehago();

try {
  const all = (await call(session, conf, 'POST', '/smarta/saac0105/6/', { dt_from: conf.from, dt_to: conf.to, ty_jungstat: '1,2,5,6', is_fix: '0' })).data ?? [];
  const cards = ids.map((id) => all.find((r) => r.sq_sbook === id));
  if (cards.some((c) => !c)) throw new Error(`카드 자료를 못 찾음: ${ids.filter((id, i) => !cards[i]).join(',')}`);

  const plan = [];
  const problems = [];
  const dayCache = new Map();
  for (const c of cards) {
    if (Number(c.ty_jungstat) !== 2) {
      problems.push(`${c.sq_sbook} ${c.nm_trade}: 전표처리 상태가 아님 (ty_jungstat=${c.ty_jungstat})`);
      continue;
    }
    if (!dayCache.has(c.da_sbook)) {
      dayCache.set(c.da_sbook, await call(session, conf, 'GET', '/smarta/sabk0102/', { start_date: c.da_sbook, end_date: c.da_sbook }));
    }
    const lines = dayCache.get(c.da_sbook);
    // 같은 가맹점·금액의 카드 자동전표 줄 → 그 전표번호의 모든 줄
    const heads = lines.filter((l) => Number(l.ty_trade) === 6 && l.nm_trade === c.nm_trade && Math.abs(Number(l.mn_sum_cha)) === Math.abs(Number(c.mn_total)));
    const acctNos = [...new Set(heads.map((l) => l.no_acct))];
    const used = new Set(plan.map((p) => `${p.date}-${p.no_acct}`));
    const free = acctNos.filter((n) => !used.has(`${c.da_sbook}-${n}`));
    // 같은 날·가맹점·금액 전표가 대상보다 많으면 어느 것인지 알 수 없으므로 중단
    const sameTargets = cards.filter((x) => x.da_sbook === c.da_sbook && x.nm_trade === c.nm_trade && x.mn_total === c.mn_total).length;
    const sameUsed = plan.filter((p) => p.date === c.da_sbook && p.card.nm_trade === c.nm_trade && p.card.mn_total === c.mn_total).length;
    if (free.length === 0 || free.length > sameTargets - sameUsed) {
      problems.push(`${c.sq_sbook} ${c.nm_trade} ${c.mn_total}원: 전표 후보 ${free.length}개`);
      continue;
    }
    const no = free[0];
    const slip = lines.filter((l) => l.no_acct === no);
    if (slip.length !== 2) {
      problems.push(`${c.sq_sbook} ${c.nm_trade}: 전표 ${no}번 줄 수가 ${slip.length}줄`);
      continue;
    }
    plan.push({ card: c, date: c.da_sbook, no_acct: no, lines: slip });
  }

  for (const p of plan) {
    console.log(`${p.date} ${p.card.nm_trade} ${p.card.mn_total}원 → 전표 ${p.no_acct}번 (${p.lines.map((l) => `${l.nm_gubn} ${l.nm_acctit}`).join(' / ')})`);
  }
  if (problems.length) {
    console.log('\n문제:', problems.join('\n  '));
    throw new Error('문제가 있어 아무것도 지우지 않았습니다.');
  }
  if (flag !== '--apply') {
    console.log(`\n미리보기: 전표 ${plan.length}개(${plan.length * 2}줄) 삭제 예정. 실행하려면 --apply`);
  } else {
    const sqAct = JSON.stringify(plan.flatMap((p) => p.lines.map((l) => String(l.sq_acttax2))));
    const base = { sq_acttax2: sqAct, acc_begin: conf.from, end_date: conf.to };
    const chk = await call(session, conf, 'POST', '/smarta/sabk0102/chk_fund_data/', base);
    if (Number(chk.cnt_fund) !== 0 || chk.sq_acttax2?.length) throw new Error(`자금 연결된 전표가 있어 중단: ${JSON.stringify(chk)}`);
    const del = await call(session, conf, 'DELETE', '/smarta/sabk0102/', base);
    console.log(`전표 삭제: ${del.list?.length ?? '?'}줄`);
    // 삭제 직후 서버가 카드 자료를 '삭제됨'(6)으로 바꾸는 처리가 늦게 끝나 되돌림을 덮어쓴다 → 잠시 기다림
    await new Promise((r) => setTimeout(r, 5000));
    for (const p of plan) {
      await call(session, conf, 'PUT', `/smarta/saac0105/6/${p.card.sq_sbook}/`, { ty_jungstat: '1', ty_addtax: '0' });
    }
    const after = (await call(session, conf, 'POST', '/smarta/saac0105/6/', { dt_from: conf.from, dt_to: conf.to, ty_jungstat: '1', is_fix: '0' })).data ?? [];
    const back = plan.filter((p) => after.some((r) => r.sq_sbook === p.card.sq_sbook)).length;
    console.log(`전표확정 상태로 되돌림: ${back}/${plan.length}건`);
  }
} finally {
  await session.close();
}
