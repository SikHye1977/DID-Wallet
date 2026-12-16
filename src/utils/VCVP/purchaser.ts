// 26.12.16 추가 ==> 대표 구매자 동반 구매자 분리
import {fullDid, hasDid, sameOwner} from './ticket';
import type {TicketInfo} from './ticket';
import type {RequestObjectBody, RequestObjectResponse} from './verifierApi';

type Role = 'PRIMARY' | 'COMPANION';
type Purchaser =
  | {role: Role; primaryPurchaserDid: string}
  | {role: null; reason: string};

// 프로젝트 문서 §5.1. 배열 순서가 의미를 가지므로 정렬·필터링하지 않는다.
export function purchaserOf(ticket: TicketInfo): Purchaser {
  const list = ticket.subject.underName;
  const first = Array.isArray(list) ? list[0]?.id : undefined;
  if (!Array.isArray(list) || !hasDid(first)) {
    return {
      role: null,
      reason:
        '티켓의 대표구매자 DID가 없습니다. 발급처에 재발급을 요청해 주세요.',
    };
  }
  if (!list.some(member => sameOwner(member?.id, ticket.ownerDid))) {
    return {
      role: null,
      reason: '티켓 소유자가 구매자 명단에 없습니다. 발급처에 확인해 주세요.',
    };
  }
  return {
    role: sameOwner(ticket.ownerDid, first) ? 'PRIMARY' : 'COMPANION',
    primaryPurchaserDid: fullDid(first),
  };
}

export function roleLabel(role: Role | null) {
  if (role === 'PRIMARY') {
    return '대표구매자';
  }
  return role === 'COMPANION' ? '동반구매자' : '구매자 정보 확인 필요';
}

export function prepareVerification(ticket: TicketInfo, selectedDid: string) {
  if (!sameOwner(ticket.ownerDid, selectedDid)) {
    throw new Error('현재 DID와 티켓 소유자가 일치하지 않습니다.');
  }
  const purchaser = purchaserOf(ticket);
  if (purchaser.role === null) {
    throw new Error(purchaser.reason);
  }
  const schemaId = ticket.schemaId;
  if (typeof schemaId !== 'string' || !schemaId.trim()) {
    throw new Error('VC에 credentialSchema.id가 없습니다.');
  }
  // 서버에 보낼 세 필드와 Wallet이 응답 대조에 쓸 정보는 분리한다.
  const body: RequestObjectBody = {
    ticketNumber: ticket.ticketNumber,
    primaryPurchaserDid: purchaser.primaryPurchaserDid,
    holderDid: fullDid(selectedDid),
  };
  return {body, role: purchaser.role, schemaId};
}

export function checkRequestObject(
  expected: ReturnType<typeof prepareVerification>,
  response: RequestObjectResponse,
) {
  // 서비스는 role, Wallet의 기존 API 타입은 presenterRole을 사용한다.
  const roles = [response.presenterRole, response.role].filter(
    role => role !== undefined,
  );
  if (!roles.length || roles.some(role => role !== expected.role)) {
    throw new Error('검증 서버의 구매자 역할을 티켓과 대조할 수 없습니다.');
  }
  if (expected.schemaId !== response.schemaURL) {
    throw new Error('검증 서버가 요구하는 Schema와 티켓의 Schema가 다릅니다.');
  }
}

export function verificationMessage(error: unknown) {
  const message =
    error instanceof Error ? error.message : '티켓 검증에 실패했습니다.';
  if (
    message === '첫 검증자는 대표구매자 DID와 일치해야 합니다.' ||
    message ===
      '대표구매자의 성공 이력이 없는 상태에서는 대표 DID만 검증이 가능합니다.'
  ) {
    return '대표구매자가 먼저 입장 검증을 완료한 뒤 다시 시도해 주세요.';
  }
  if (
    message === '티켓에 저장된 대표구매자 DID와 요청값이 일치하지 않습니다.'
  ) {
    return '검증 서버에 등록된 대표구매자와 티켓 정보가 다릅니다. 현장 담당자에게 확인해 주세요.';
  }
  return message;
}
