import { handle } from '../../../_json.js';
import { body, intId } from '../../../../../src/erp/http.js';
import { requireUser } from '../../../../../src/erp/auth.js';
import { getCompany, updateCompany } from '../../../../../src/erp/repo.js';

export const dynamic = 'force-dynamic';

export const GET = (req, { params }) =>
  handle('GET /api/erp/companies/:id', async () => {
    requireUser(req);
    return [200, { company: getCompany(intId((await params).id)) }];
  });

export const PATCH = (req, { params }) =>
  handle('PATCH /api/erp/companies/:id', async () => {
    const user = requireUser(req);
    return [200, { company: updateCompany(intId((await params).id), await body(req), user.id) }];
  });
