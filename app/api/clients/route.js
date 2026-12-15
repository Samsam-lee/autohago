import { handle } from '../_json.js';
import { loadClients } from '../../../src/web/service.js';

export const dynamic = 'force-dynamic';

export function GET(req) {
  return handle('GET /api/clients', async () => {
    const data = await loadClients(new URL(req.url).searchParams.get('refresh') === '1');
    return [data.loggedIn ? 200 : 401, data];
  });
}
