import { handle } from '../../_json.js';
import { body } from '../../../../src/erp/http.js';
import { requireUser } from '../../../../src/erp/auth.js';
import { listJobs, createJobs } from '../../../../src/erp/repo.js';
import { JOB_TYPES, JOB_STATUS } from '../../../../src/erp/jobs-def.js';

export const dynamic = 'force-dynamic';

export const GET = (req) =>
  handle('GET /api/erp/jobs', async () => {
    requireUser(req);
    const q = new URL(req.url).searchParams;
    return [200, { jobs: listJobs({ status: q.get('status') || undefined }), types: JOB_TYPES, statuses: JOB_STATUS }];
  });

export const POST = (req) =>
  handle('POST /api/erp/jobs', async () => {
    const user = requireUser(req);
    return [201, createJobs(await body(req), user.id)];
  });
