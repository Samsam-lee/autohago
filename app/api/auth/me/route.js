import { handle } from '../../_json.js';
import { requireUser } from '../../../../src/erp/auth.js';

export const dynamic = 'force-dynamic';

export const GET = (req) => handle('GET /api/auth/me', async () => [200, { user: requireUser(req) }]);
