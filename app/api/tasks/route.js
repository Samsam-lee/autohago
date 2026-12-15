import { handle } from '../_json.js';
import { TASKS, HttpError } from '../../../src/web/service.js';

export function POST(req) {
  return handle('POST /api/tasks', async () => {
    const { task, clients = [] } = await req.json().catch(() => ({}));
    const def = TASKS.find((t) => t.id === task);
    if (!def) throw new HttpError(400, '알 수 없는 작업입니다.');
    if (!Array.isArray(clients) || clients.length === 0) throw new HttpError(400, '수임처를 선택해 주세요.');
    if (!def.ready) return [501, { message: `'${def.name}' 기능은 아직 준비 중입니다. (선택 ${clients.length}곳)`, task, count: clients.length }];
    return [501, { message: '준비 중' }];
  });
}
