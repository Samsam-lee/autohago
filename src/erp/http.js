// Route Handler 공통 도구 (위하고 브라우저 코드와 분리해서 서버에서도 가볍게 불러온다)

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** JSON 본문을 읽는다. 형식이 틀리면 400. */
export async function body(req) {
  try {
    const b = await req.json();
    if (b && typeof b === 'object') return b;
  } catch {
    // 아래에서 처리
  }
  throw new HttpError(400, '요청 본문이 올바른 JSON이 아닙니다.');
}

/** 숫자 id 경로 값을 확인한다. */
export function intId(v) {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, '잘못된 id입니다.');
  return n;
}
