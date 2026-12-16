import { handle } from '../_json.js';
import { TASKS, HttpError, runSlipTask } from '../../../src/web/service.js';

export function POST(req) {
  return handle('POST /api/tasks', async () => {
    const { task, clients = [] } = await req.json().catch(() => ({}));
    const def = TASKS.find((t) => t.id === task);
    if (!def) throw new HttpError(400, '알 수 없는 작업입니다.');
    if (!Array.isArray(clients) || clients.length === 0) throw new HttpError(400, '수임처를 선택해 주세요.');
    if (!def.ready) return [501, { message: `'${def.name}' 기능은 아직 준비 중입니다. (선택 ${clients.length}곳)`, task, count: clients.length }];

    if (task === 'slip') {
      const results = await runSlipTask(clients);
      const ok = results.filter((r) => r.ok).length;
      return [200, { message: `전표처리 ${ok}/${results.length}곳 완료`, results }];
    }
    return [501, { message: '준비 중' }];
  });
}
