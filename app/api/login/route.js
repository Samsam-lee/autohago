import { handle } from '../_json.js';
import { startVisible, getWindowOpen } from '../../../src/web/service.js';

export function POST() {
  return handle('POST /api/login', async () => {
    const started = await startVisible('login');
    return [started ? 202 : 409, { windowOpen: getWindowOpen(), message: started ? undefined : '위하고 창이 이미 열려 있습니다.' }];
  });
}
