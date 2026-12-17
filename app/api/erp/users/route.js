import { handle } from '../../_json.js';
import { requireUser } from '../../../../src/erp/auth.js';
import { listUsers } from '../../../../src/erp/repo.js';

export const dynamic = 'force-dynamic';

export const GET = (req) =>
  handle('GET /api/erp/users', async () => {
    requireUser(req);
    return [200, { users: listUsers() }];
  });
