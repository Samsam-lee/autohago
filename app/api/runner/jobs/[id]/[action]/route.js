// POST /api/runner/jobs/:id/start | log | complete | fail  (실행기 토큰)
import { handle } from '../../../../_json.js';
import { body, intId, HttpError } from '../../../../../../src/erp/http.js';
import { requireRunner } from '../../../../../../src/erp/auth.js';
import { runnerStart, runnerLog, runnerComplete, runnerFail } from '../../../../../../src/erp/repo.js';

export const dynamic = 'force-dynamic';

const ACTIONS = {
  start: (r, id) => runnerStart(r, id),
  log: (r, id, b) => runnerLog(r, id, b.lines),
  complete: (r, id, b) => runnerComplete(r, id, b),
  fail: (r, id, b) => runnerFail(r, id, b),
};

export const POST = (req, { params }) =>
  handle('POST /api/runner/jobs/:id/:action', async () => {
    const runner = requireRunner(req);
    const p = await params;
    const fn = ACTIONS[p.action];
    if (!fn) throw new HttpError(404, '없는 동작입니다.');
    const b = p.action === 'start' ? {} : await body(req);
    fn(runner, intId(p.id), b);
    return [200, { ok: true }];
  });
