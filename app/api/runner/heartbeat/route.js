import { handle } from '../../_json.js';
import { body } from '../../../../src/erp/http.js';
import { requireRunner } from '../../../../src/erp/auth.js';
import { runnerHeartbeat } from '../../../../src/erp/repo.js';

export const dynamic = 'force-dynamic';

export const POST = (req) =>
  handle('POST /api/runner/heartbeat', async () => {
    const runner = requireRunner(req);
    const b = await body(req);
    runnerHeartbeat(runner, b.version);
    return [200, { ok: true, runnerId: runner.id }];
  });
