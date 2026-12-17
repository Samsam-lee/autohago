// POST /api/erp/jobs/:id/retry | cancel
import { handle } from '../../../../_json.js';
import { intId, HttpError } from '../../../../../../src/erp/http.js';
import { requireUser } from '../../../../../../src/erp/auth.js';
import { retryJob, cancelJob } from '../../../../../../src/erp/repo.js';

export const dynamic = 'force-dynamic';

const ACTIONS = { retry: retryJob, cancel: cancelJob };

export const POST = (req, { params }) =>
  handle('POST /api/erp/jobs/:id/:action', async () => {
    const user = requireUser(req);
    const p = await params;
    const fn = ACTIONS[p.action];
    if (!fn) throw new HttpError(404, '없는 동작입니다.');
    return [200, { job: fn(intId(p.id), user.id) }];
  });
