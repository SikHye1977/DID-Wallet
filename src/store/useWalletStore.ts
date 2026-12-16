// 26.12.16 수정 ==> 소유자별로 저장 갱신 삭제
import {create} from 'zustand';
import {persist, type PersistStorage} from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {purchaserOf} from '../utils/VCVP/purchaser';
import type {DidData} from '../types/did';
import {isCurrentTicket, readTicket, sameOwner} from '../utils/VCVP/ticket';

type SaveResult = 'added' | 'updated' | 'existing';

interface WalletState {
  didList: DidData[];
  selectedDid: DidData | null;
  vcList: any[];

  addDid: (item: DidData) => boolean;
  setDidList: (list: DidData[]) => void;
  setSelectedDid: (did: DidData | null) => void;
  setVcList: (list: any[]) => void;
  addVc: (vc: unknown) => Promise<SaveResult>;
  removeVc: (vc: unknown) => Promise<void>;
}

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

// 응답이 멈춰도 사용자가 다시 읽을 수 있다. 늦게 도착한 이전 응답은 적용하지 않는다.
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

// 두 티켓의 저장 또는 삭제가 겹칠 때 먼저 시작한 변경의 결과를 기다린다.
let pending = Promise.resolve();
function queueTicketChange<T>(change: () => Promise<T>) {
  const result = pending.then(waitForWallet).then(change);
  pending = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

export const useWalletStore = create<WalletState>()(
  persist(
    (persistSet, get) => {
      // 메모리 변경 전에 모든 DID·VC 액션이 같은 복원 검사를 거친다.
      const set = (patch: Partial<WalletState>) => {
        requireReady();
        return persistSet(patch);
      };
      // persist의 set은 메모리를 먼저 갱신하고 AsyncStorage 쓰기 결과를 반환한다.
      const save = async (vcList: any[], selectedDid: DidData | null) => {
        const before = get();
        try {
          await set({vcList, selectedDid});
        } catch {
          const current = get();
          if (current.vcList === vcList) {
            // 저장 실패 시 그사이 사용자가 직접 바꾼 DID 선택은 유지한다.
            const rollback = {
              vcList: before.vcList,
              selectedDid:
                current.selectedDid === selectedDid
                  ? before.selectedDid
                  : current.selectedDid,
            };
            try {
              await set(rollback);
            } catch {
              throw new Error(
                '저장소 쓰기에 실패했습니다. 저장 공간을 확인해 주세요.',
              );
            }
          }
          throw new Error(
            '티켓 변경을 저장하지 못했습니다. 다시 시도해 주세요.',
          );
        }
      };

      return {
        didList: [],
        selectedDid: null,
        vcList: [],

        addDid: item => {
          const {didList} = get();
          if (didList.some(existing => existing.did === item.did)) {
            return false;
          }
          set({didList: [...didList, item], selectedDid: item});
          return true;
        },
        setDidList: didList => set({didList}),
        setSelectedDid: selectedDid => set({selectedDid}),
        setVcList: vcList => set({vcList}),

        addVc: vc =>
          queueTicketChange<SaveResult>(async () => {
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
          queueTicketChange(async () => {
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
      };
    },
    {
      name: 'wallet-zustand-storage-v2',
      storage: walletStorage,
      version: 0,
      onRehydrateStorage: () => {
        useWalletRestore.setState({phase: 'loading'});
        return (state, error) => {
          useWalletRestore.setState({
            phase: state && !error ? 'ready' : 'failed',
          });
        };
      },
    },
  ),
);
