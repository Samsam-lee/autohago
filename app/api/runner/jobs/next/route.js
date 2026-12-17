import { handle } from '../../../_json.js';
import { requireRunner } from '../../../../../src/erp/auth.js';
import { takeNextJob } from '../../../../../src/erp/repo.js';

export const dynamic = 'force-dynamic';

/** 다음 작업. 없으면 204. */
export async function GET(req) {
  let none = false;
  const res = await handle('GET /api/runner/jobs/next', async () => {
    const next = takeNextJob(requireRunner(req));
    none = !next;
    return [200, next ?? {}];
  });
  return none ? new Response(null, { status: 204 }) : res;
}
