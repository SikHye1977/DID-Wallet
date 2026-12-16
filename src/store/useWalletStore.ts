// 26.12.16 수정 ==> 소유자별로 저장 갱신 삭제
import {create} from 'zustand';
import {persist, createJSONStorage} from 'zustand/middleware';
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

// 앱을 열자마자 발급 요청이 도착해도 기존 DID와 VC의 복원을 먼저 기다린다.
let finishRestore: (success: boolean) => void;
const restored = new Promise<boolean>(resolve => {
  finishRestore = resolve;
});

export async function waitForWallet() {
  if (!(await restored)) {
    throw new Error('저장된 지갑을 읽지 못했습니다. 앱을 다시 실행해 주세요.');
  }
}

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
    (set, get) => {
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
      storage: createJSONStorage(() => AsyncStorage),
      onRehydrateStorage: () => (state, error) => {
        finishRestore(!!state && !error);
      },
    },
  ),
);
