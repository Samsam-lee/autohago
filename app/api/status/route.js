import { handle } from '../_json.js';
import { getWindowOpen, TASKS } from '../../../src/web/service.js';

export const dynamic = 'force-dynamic';

export function GET() {
  return handle('GET /api/status', async () => [200, { windowOpen: getWindowOpen(), tasks: TASKS }]);
}
