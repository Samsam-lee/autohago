// Route Handler 공통: 처리 함수의 [status, data]를 JSON 응답으로, 오류는 상태코드와 메시지로 바꾼다.
export async function handle(label, fn) {
  try {
    const [status, data] = await fn();
    return Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    console.error(`${label}:`, e.message);
    return Response.json(
      { message: e.status ? e.message : `오류가 발생했습니다: ${e.message}` },
      { status: e.status ?? 500 }
    );
  }
}
