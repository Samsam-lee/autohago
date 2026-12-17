import { handle } from '../../_json.js';
import { requireUser } from '../../../../src/erp/auth.js';
import { dashboard } from '../../../../src/erp/repo.js';

export const dynamic = 'force-dynamic';

export const GET = (req) =>
  handle('GET /api/erp/dashboard', async () => {
    requireUser(req);
    return [200, dashboard()];
  });
