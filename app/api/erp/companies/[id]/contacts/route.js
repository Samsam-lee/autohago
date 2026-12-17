import { handle } from '../../../../_json.js';
import { body, intId } from '../../../../../../src/erp/http.js';
import { requireUser } from '../../../../../../src/erp/auth.js';
import { addContact } from '../../../../../../src/erp/repo.js';

export const dynamic = 'force-dynamic';

export const POST = (req, { params }) =>
  handle('POST /api/erp/companies/:id/contacts', async () => {
    const user = requireUser(req);
    return [201, { contact: addContact(intId((await params).id), await body(req), user.id) }];
  });
