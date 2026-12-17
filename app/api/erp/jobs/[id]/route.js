import { handle } from '../../../_json.js';
import { intId } from '../../../../../src/erp/http.js';
import { requireUser } from '../../../../../src/erp/auth.js';
import { getJob } from '../../../../../src/erp/repo.js';

export const dynamic = 'force-dynamic';

export const GET = (req, { params }) =>
  handle('GET /api/erp/jobs/:id', async () => {
    requireUser(req);
    return [200, { job: getJob(intId((await params).id)) }];
  });
