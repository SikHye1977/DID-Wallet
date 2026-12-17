// 26.12.16 수정 ==> 소유자별로 저장 갱신 삭제
import {create, type StateCreator} from 'zustand';
import {persist, type PersistStorage} from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {purchaserOf} from '../utils/VCVP/purchaser';
import type {DidData} from '../types/did';
import {
  isCurrentTicket,
  readTicket,
  sameOwner,
  ticketsForDid,
} from '../utils/VCVP/ticket';

type SaveResult = 'added' | 'updated' | 'existing';

// ============================================================
// 26.12.17 수정 (한승훈)
// DID 및 VC 저장 완료를 확인할 수 있도록 비동기 액션 적용
// ============================================================
interface WalletState {
  didList: DidData[];
  selectedDid: DidData | null;
  vcList: any[];

  addDid: (item: DidData) => Promise<boolean>;

  setSelectedDid: (did: DidData | null) => Promise<void>;

  updateDid: (
    did: string,
    patch: Partial<Pick<DidData, 'alias' | 'isRegistered'>>,
  ) => Promise<void>;

  deleteDid: (did: string) => Promise<void>;

  addVc: (vc: unknown) => Promise<SaveResult>;

  removeVc: (vc: unknown) => Promise<void>;
}
// ============================================================
// 26.12.17 수정 (한승훈)
// DID 및 VC 저장 완료를 확인할 수 있도록 비동기 액션 적용
// ============================================================

// 복원 상태는 지갑에 저장하지 않는다. 읽기 실패 시 초기 상태를 쓰지 않도록 분리한다.
type RestorePhase = 'loading' | 'ready' | 'failed';
export const useWalletRestore = create<{phase: RestorePhase}>(() => ({
  phase: 'loading',
}));

function requireReady() {
  const phase = useWalletRestore.getState().phase;
  if (phase !== 'ready') {
    throw new Error(
      phase === 'loading'
        ? '지갑을 복원하는 중입니다.'
        : '지갑을 읽지 못했습니다. 다시 불러와 주세요.',
    );
  }
}

// 첫 시도의 결과를 계속 참조하지 않고 현재 복원 상태를 기다린다.
export async function waitForWallet() {
  if (useWalletRestore.getState().phase === 'loading') {
    await new Promise<void>(resolve => {
      const stop = useWalletRestore.subscribe(({phase}) => {
        if (phase !== 'loading') {
          stop();
          resolve();
        }
      });
    });
  }
  requireReady();
}

type WalletData = Pick<WalletState, 'didList' | 'selectedDid' | 'vcList'>;

function hasDidField(item: unknown) {
  return (
    typeof item === 'object' &&
    item !== null &&
    'did' in item &&
    typeof item.did === 'string' &&
    item.did.trim().length > 0
  );
}

// 기존 Zustand의 {state, version} 형식을 유지한다. 키 부재와 JSON의 null을 구분한다.
async function readStoredWallet(key: string) {
  const raw = await AsyncStorage.getItem(key);
  if (raw === null) {
    // 네이티브 모듈이 빈 문자열도 null로 돌려줄 수 있다.
    const keys = await AsyncStorage.getAllKeys();
    if (keys.includes(key)) {
      throw new Error('저장된 지갑의 내용을 읽지 못했습니다.');
    }
    return null;
  }

  const value = JSON.parse(raw);
  const data = value?.state;
  if (
    (value?.version !== undefined && value.version !== 0) ||
    !Array.isArray(data?.didList) ||
    !data.didList.every(hasDidField) ||
    !Array.isArray(data.vcList) ||
    (data.selectedDid != null && !hasDidField(data.selectedDid))
  ) {
    throw new Error('저장된 지갑 형식을 확인해 주세요.');
  }
  return value;
}

// 응답이 멈춰도 사용자가 다시 읽을 수 있다.
// 늦게 도착한 이전 응답은 적용하지 않는다.
const READ_TIMEOUT_MS = 15_000;

const walletStorage: PersistStorage<WalletData, Promise<void>> = {
  async getItem(key) {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('지갑 읽기 시간 초과')),
        READ_TIMEOUT_MS,
      );
    });

    try {
      return await Promise.race([readStoredWallet(key), timeout]);
    } finally {
      clearTimeout(timer);
    }
  },

  setItem(key, value) {
    requireReady();
    return AsyncStorage.setItem(key, JSON.stringify(value));
  },

  removeItem(key) {
    requireReady();
    return AsyncStorage.removeItem(key);
  },
};

// ============================================================
// 26.12.17 수정 (한승훈)
// DID 및 VC 공통 저장 대기열 구성
// AsyncStorage 저장 성공 후 Zustand 메모리 갱신
// ============================================================

const WALLET_STORAGE_KEY = 'wallet-zustand-storage-v2';
const WALLET_STORAGE_VERSION = 0;

let pending = Promise.resolve();

function queueWalletChange<T>(change: () => Promise<T>) {
  const result = pending.then(waitForWallet).then(change);

  // 이전 작업이 실패하더라도 다음 저장 요청을 처리한다.
  pending = result.then(
    () => undefined,
    () => undefined,
  );

  return result;
}

const createWallet: StateCreator<
  WalletState,
  [],
  [['zustand/persist', WalletData]]
> = (setMemory, get, api) => {
  /**
   * DID 및 VC 공통 저장 함수
   *
   * 1. 지갑 복원 상태 확인
   * 2. 기존 지갑 데이터와 변경 데이터 결합
   * 3. AsyncStorage 저장
   * 4. 저장 성공 시 메모리 갱신
   */
  const commit = async (patch: Partial<WalletData>) => {
    requireReady();

    const {didList, selectedDid, vcList} = get();

    const next: WalletData = {
      didList,
      selectedDid,
      vcList,
      ...patch,
    };

    try {
      await walletStorage.setItem(WALLET_STORAGE_KEY, {
        state: next,
        version: WALLET_STORAGE_VERSION,
      });
    } catch {
      throw new Error(
        '지갑 데이터를 저장하지 못했습니다. 저장 공간을 확인하고 다시 시도해 주세요.',
      );
    }

    // AsyncStorage 저장이 성공한 경우에만 메모리 갱신
    // persist의 중복 저장을 방지하기 위해 외부 set을 사용한다.
    setMemory(next);
  };

  // 기존 VC 저장 함수의 호출 구조 유지
  const save = async (vcList: any[], selectedDid: DidData | null) => {
    await commit({vcList, selectedDid});
  };

  return persist<WalletState, [], [], WalletData>(
    () => ({
      didList: [],
      selectedDid: null,
      vcList: [],

      /**
       * 1. DID 생성 및 저장
       */
      addDid: item =>
        queueWalletChange(async () => {
          const {didList} = get();

          if (didList.some(existing => sameOwner(existing.did, item.did))) {
            return false;
          }

          await commit({
            didList: [...didList, item],
            selectedDid: item,
          });

          return true;
        }),

      /**
       * 2. DID 선택
       */
      setSelectedDid: item =>
        queueWalletChange(async () => {
          const {didList, selectedDid} = get();

          if (!item) {
            await commit({selectedDid: null});
            return;
          }

          // 현재 지갑에 존재하는 최신 DID 데이터 사용
          const target = didList.find(existing =>
            sameOwner(existing.did, item.did),
          );

          if (!target) {
            throw new Error('선택한 DID를 지갑에서 찾을 수 없습니다.');
          }

          if (selectedDid === target) {
            return;
          }

          await commit({selectedDid: target});
        }),

      /**
       * 3. DID 등록 상태 및 별칭 변경
       */
      updateDid: (did, patch) =>
        queueWalletChange(async () => {
          const {didList, selectedDid} = get();

          const target = didList.find(item => sameOwner(item.did, did));

          if (!target) {
            throw new Error('변경할 DID를 지갑에서 찾을 수 없습니다.');
          }

          const updatedDid: DidData = {
            ...target,
            ...patch,
          };

          const updatedList = didList.map(item =>
            sameOwner(item.did, did) ? updatedDid : item,
          );

          await commit({
            didList: updatedList,
            selectedDid: sameOwner(selectedDid?.did, did)
              ? updatedDid
              : selectedDid,
          });
        }),

      // ============================================================
      // 26.12.17 수정 (한승훈)
      // 보유 티켓이 존재하는 DID 삭제 제한
      // ============================================================

      /**
       * 4. DID 삭제
       */
      deleteDid: did =>
        queueWalletChange(async () => {
          const {didList, selectedDid, vcList} = get();

          // 삭제 요청 이후 선택된 DID가 변경되었는지 확인
          if (!sameOwner(selectedDid?.did, did)) {
            throw new Error('선택된 DID가 변경되었습니다. 다시 확인해 주세요.');
          }

          // 현재 DID가 보유한 티켓 확인
          const ownedTickets = ticketsForDid(vcList, did);

          // 티켓을 보유하고 있는 DID는 삭제할 수 없다.
          if (ownedTickets.length > 0) {
            throw new Error(
              `현재 DID에 보유 중인 티켓이 ${ownedTickets.length}장 있습니다.\n\n티켓을 보유한 DID는 삭제할 수 없습니다.`,
            );
          }

          const updatedList = didList.filter(item => !sameOwner(item.did, did));

          if (updatedList.length === didList.length) {
            throw new Error('삭제할 DID를 지갑에서 찾을 수 없습니다.');
          }

          // DID 삭제 및 다음 DID 자동 선택
          await commit({
            didList: updatedList,
            selectedDid: updatedList[0] ?? null,
          });
        }),

      // ============================================================
      // 26.12.17 수정 (한승훈)
      // 보유 티켓이 존재하는 DID 삭제 제한
      // ============================================================

      // ============================================================
      // 26.12.17 수정 (한승훈)
      // DID 및 VC 공통 저장 처리
      // ============================================================

      addVc: vc =>
        queueWalletChange<SaveResult>(async () => {
          const ticket = readTicket(vc);
          if (!ticket) {
            throw new Error(
              'VC의 소유 DID 또는 티켓 번호가 유효하지 않습니다.',
            );
          }

          const {didList, selectedDid, vcList} = get();
          const owner = didList.find(item =>
            sameOwner(item.did, ticket.ownerDid),
          );
          if (!owner) {
            throw new Error('발급된 VC의 소유 DID가 지갑에 없습니다.');
          }

          const matches = (item: unknown) =>
            readTicket(item)?.key === ticket.key;
          const previous = vcList.find(matches);
          if (previous && JSON.stringify(previous) === JSON.stringify(vc)) {
            if (selectedDid?.did !== owner.did) {
              await save(vcList, owner);
            }
            return 'existing';
          }

          // 기존에 검증할 수 있던 티켓을 불완전한 재발급 응답으로 덮어쓰지 않는다.
          const old = readTicket(previous);
          if (old && purchaserOf(old).role && !purchaserOf(ticket).role) {
            throw new Error(
              '재발급된 구매자 정보가 불완전해 기존 티켓을 유지합니다.',
            );
          }
          if (old?.schemaId && !ticket.schemaId) {
            throw new Error(
              '재발급된 Schema 정보가 없어 기존 티켓을 유지합니다.',
            );
          }

          // 원본 VC와 proof를 그대로 보존한다. 재발급은 같은 DID와 번호의 항목만 갱신한다.
          await save([vc, ...vcList.filter(item => !matches(item))], owner);
          return previous ? 'updated' : 'added';
        }),

      removeVc: vc =>
        queueWalletChange(async () => {
          const {selectedDid, vcList} = get();
          if (!isCurrentTicket(vc, get())) {
            throw new Error(
              '선택한 티켓이 변경되었습니다. 목록을 다시 확인해 주세요.',
            );
          }
          await save(
            vcList.filter(item => item !== vc),
            selectedDid,
          );
        }),
    }),

    {
      name: WALLET_STORAGE_KEY,
      storage: walletStorage,
      version: WALLET_STORAGE_VERSION,

      // 기존 지갑 자동 복원 및 복원 실패 방지 로직 유지
      onRehydrateStorage: () => {
        useWalletRestore.setState({phase: 'loading'});

        return (state, error) => {
          useWalletRestore.setState({
            phase: state && !error ? 'ready' : 'failed',
          });
        };
      },
    },
  )(setMemory, get, api);
};

export const useWalletStore = create<WalletState>()(createWallet);
