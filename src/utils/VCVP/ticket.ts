// 26.12.16 추가 VC 원본을 변경하지 않고 발급, 목록, 삭제, 검증에서 같은 식별자를 쓴다.
export type TicketInfo = {
  ownerDid: string;
  ticketNumber: string;
  key: string;
  subject: {
    id: string;
    ticketNumber: string | number;
    event?: {name?: string};
    issuedBy?: {name?: string};
    underName?: TicketHolder | TicketHolder[];
  };
  schemaId?: string;
};

type TicketHolder = {id?: string; name?: string};

// 이 앱의 VP 생성기가 붙이는 did:sov:만 짧은 DID와 같은 값으로 취급한다.
export function fullDid(did: string) {
  return did.startsWith('did:') ? did : 'did:sov:' + did;
}

// 빈 값, 공백이 섞인 값과 식별자가 없는 DID 접두사는 허용하지 않는다.
export function hasDid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    !!value &&
    !/\s/.test(value) &&
    (!value.startsWith('did:') || /^did:[a-z0-9]+:.+$/.test(value))
  );
}

export function sameOwner(a?: string, b?: string) {
  return hasDid(a) && hasDid(b) && fullDid(a) === fullDid(b);
}

export function ticketKey(ownerDid: string, ticketNumber: string) {
  return JSON.stringify([fullDid(ownerDid), ticketNumber]);
}

export function readTicket(vc: any): TicketInfo | null {
  const credential = vc?.credentialSubject ? vc : vc?.credential;
  const subject = credential?.credentialSubject;
  const ownerDid = subject?.id;
  const number = subject?.ticketNumber;
  if (!hasDid(ownerDid)) {
    return null;
  }
  if (typeof number !== 'string' && !Number.isSafeInteger(number)) {
    return null;
  }
  const ticketNumber = String(number).trim();
  if (!ticketNumber) {
    return null;
  }
  const schema = credential.credentialSchema?.id ?? vc?.credentialSchema?.id;
  return {
    ownerDid,
    ticketNumber,
    key: ticketKey(ownerDid, ticketNumber),
    subject,
    schemaId: typeof schema === 'string' && schema.trim() ? schema : undefined,
  };
}

export function ticketTitle(ticket: TicketInfo) {
  const {event, issuedBy} = ticket.subject;
  for (const name of [event?.name, issuedBy?.name]) {
    if (typeof name === 'string' && name.trim()) {
      return name.trim();
    }
  }
  return '공연/이벤트 티켓';
}

// 전송용 포장 객체가 서명된 VC를 감싼 경우 내부 VC 그대로 VP에 넣는다.
export function presentationCredential(vc: any) {
  if (
    !vc?.credentialSubject &&
    !vc?.proof &&
    vc?.credential?.credentialSubject
  ) {
    return vc.credential;
  }
  return vc;
}

export function ticketsForDid(list: any[], did?: string) {
  return list.filter(vc => sameOwner(readTicket(vc)?.ownerDid, did));
}

export function isCurrentTicket(
  vc: unknown,
  wallet: {
    selectedDid: {did: string} | null;
    vcList: unknown[];
  },
) {
  return (
    wallet.vcList.includes(vc) &&
    sameOwner(readTicket(vc)?.ownerDid, wallet.selectedDid?.did)
  );
}
