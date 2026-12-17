import { handle } from '../../_json.js';
import { body } from '../../../../src/erp/http.js';
import { requireUser } from '../../../../src/erp/auth.js';
import { listCompanies, createCompany } from '../../../../src/erp/repo.js';

export const dynamic = 'force-dynamic';

export const GET = (req) =>
  handle('GET /api/erp/companies', async () => {
    requireUser(req);
    return [200, { companies: listCompanies() }];
  });

export const POST = (req) =>
  handle('POST /api/erp/companies', async () => {
    const user = requireUser(req);
    return [201, { company: createCompany(await body(req), user.id) }];
  });
