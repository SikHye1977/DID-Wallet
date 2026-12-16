// 26.12.16 수정
import {readTicket} from './ticket';

export async function getVC(url: string): Promise<any> {
  if (!url) {
    throw new Error('VC 발급 URL이 없습니다.');
  }

  // 요청 하나가 응답하지 않아도 대기 중인 다음 발급을 처리할 수 있게 한다.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  let response: Response;
  let responseText: string;
  try {
    response = await fetch(url, {
      headers: {'Cache-Control': 'no-cache'},
      signal: controller.signal,
    });
    responseText = await response.text();
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(
        'VC 발급 응답 시간이 초과되었습니다. 다시 요청해 주세요.',
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }

  let result: any;

  try {
    result = JSON.parse(responseText);
  } catch {
    throw new Error(
      `VC 발급 서버가 올바른 JSON을 반환하지 않았습니다. HTTP ${response.status}`,
    );
  }

  // HTTP 오류 또는 body 안에 포함된 오류 모두 검사
  if (
    !response.ok ||
    (typeof result?.status === 'number' && result.status >= 400)
  ) {
    throw new Error(
      result?.message ||
        result?.error ||
        `VC 발급 요청에 실패했습니다. HTTP ${response.status}`,
    );
  }

  const vc = result?.vc ?? result;
  if (!readTicket(vc)) {
    throw new Error('VC의 소유 DID 또는 티켓 번호가 유효하지 않습니다.');
  }
  return vc;
}
