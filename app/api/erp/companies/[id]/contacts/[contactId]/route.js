import { handle } from '../../../../../_json.js';
import { intId } from '../../../../../../../src/erp/http.js';
import { requireUser } from '../../../../../../../src/erp/auth.js';
import { deleteContact } from '../../../../../../../src/erp/repo.js';

export const dynamic = 'force-dynamic';

export const DELETE = (req, { params }) =>
  handle('DELETE /api/erp/companies/:id/contacts/:contactId', async () => {
    const user = requireUser(req);
    const p = await params;
    deleteContact(intId(p.id), intId(p.contactId), user.id);
    return [200, { ok: true }];
  });
