import { handle } from '../../_json.js';
import { body, HttpError } from '../../../../src/erp/http.js';
import { requireUser, issueRunnerToken } from '../../../../src/erp/auth.js';
import { listRunners, audit } from '../../../../src/erp/repo.js';

export const dynamic = 'force-dynamic';

export const GET = (req) =>
  handle('GET /api/erp/runners', async () => {
    const user = requireUser(req);
    return [200, { runners: listRunners(user) }];
  });

/** 실행기 토큰 발급. 토큰 원문은 이 응답에서 한 번만 보여 준다. 관리자는 다른 직원 것도 발급할 수 있다. */
export const POST = (req) =>
  handle('POST /api/erp/runners', async () => {
    const user = requireUser(req);
    const b = await body(req);
    const pcName = String(b.pcName ?? '').trim().slice(0, 60);
    if (!pcName) throw new HttpError(400, 'PC 이름을 입력하세요.');
    const forUser = b.userId && user.role === 'admin' ? Number(b.userId) : user.id;
    const r = issueRunnerToken(forUser, pcName);
    audit(user.id, 'runner.issue', 'runner', r.id, { pcName, userId: forUser });
    return [201, r];
  });
