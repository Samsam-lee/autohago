import { handle } from '../../../_json.js';
import { intId } from '../../../../../src/erp/http.js';
import { requireUser } from '../../../../../src/erp/auth.js';
import { revokeRunner } from '../../../../../src/erp/repo.js';

export const dynamic = 'force-dynamic';

export const DELETE = (req, { params }) =>
  handle('DELETE /api/erp/runners/:id', async () => {
    const user = requireUser(req);
    revokeRunner(intId((await params).id), user);
    return [200, { ok: true }];
  });
