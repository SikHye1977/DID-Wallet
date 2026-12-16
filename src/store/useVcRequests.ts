// 26.12.16 ==> 발급 URL이 같아도 새 동작을 처리할 수 있게
import {create} from 'zustand';

type VcRequest = {
  id: number;
  targetUrl: string;
  messageId?: string;
};

// 발급 URL은 저장소나 화면 파라미터에 남기지 않는다.
export const useVcRequests = create<{
  queue: VcRequest[];
  processing: boolean;
}>(() => ({queue: [], processing: false}));

let nextId = 0;

export function enqueueVcRequest(targetUrl: string, messageId?: string) {
  const url = targetUrl.trim();
  if (!url) {
    return false;
  }

  // 처리 중인 같은 FCM 이벤트만 중복으로 간주한다.
  const {queue} = useVcRequests.getState();
  if (
    messageId &&
    queue.some(item => item.messageId === messageId && item.targetUrl === url)
  ) {
    return false;
  }

  const request = {id: ++nextId, targetUrl: url, messageId};
  useVcRequests.setState({queue: [...queue, request]});
  return true;
}

export async function processVcRequest(
  request: VcRequest,
  receive: (url: string) => Promise<void>,
) {
  const state = useVcRequests.getState();
  // 화면 재진입이나 effect 재실행 시 이미 처리한 요청을 다시 전송하지 않는다.
  if (state.processing || state.queue[0]?.id !== request.id) {
    return;
  }

  useVcRequests.setState({processing: true});
  try {
    await receive(request.targetUrl);
  } finally {
    // 처리 중에 추가된 다음 요청은 유지한다. 실패해도 다음 요청을 막지 않는다.
    useVcRequests.setState(current => ({
      queue: current.queue.slice(1),
      processing: false,
    }));
  }
}
