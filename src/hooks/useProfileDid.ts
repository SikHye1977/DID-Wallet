import {useRef, useState} from 'react';
import {Alert, Platform} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {WalletNavigationProp} from '../types/navigation';
import {createLocalDid} from '../utils/did/createLocalDid';
import {
  registerDID,
  addPublicKeysToAttrib,
  setupIndyPool,
} from '../utils/did/DIDGenerator';

import {DidData} from '../types/did';
import {useWalletStore} from '../store/useWalletStore';
import {ticketsForDid} from '../utils/VCVP/ticket';

// 26.08.18
// 에뮬레이터 테스트용
import {isAndroidEmulator} from '../utils/device/isAndroidEmulator';

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// 26.12.17 수정 (한승훈)
// 원장 등록은 완료됐지만 기기 저장이 완료되지 않은 DID 관리
const pendingRegistration = new Set<string>();
/**
 * ============================================================
 * Android Emulator 임시 테스트 옵션
 * ============================================================
 *
 * true:
 *   Android에서
 *   Camera → Face API → Fuzzy Extractor → RSA
 *   과정을 건너뛰고
 *   DID + Ed25519 + X25519까지만 생성한다.
 *
 * false:
 *   Android에서도 기존 CameraScreen을 통한
 *   전체 생체 DID 생성 과정을 수행한다.
 *
 * Galaxy Tab 실기기에서 생체 DID를 테스트하기 시작하면
 * false로 변경하면 된다.
 */
// const SKIP_FACE_ON_ANDROID_EMULATOR = false;

// 26.12.16 수정
export const useProfileDid = () => {
  const navigation = useNavigation<WalletNavigationProp>();
  const creating = useRef(false);

  /**
   * ============================================================
   * Zustand Wallet Store
   * ============================================================
   */
  const {didList, selectedDid, setSelectedDid, updateDid, deleteDid} =
    useWalletStore();

  const [isRegistering, setIsRegistering] = useState<boolean>(false);

  /**
   * ============================================================
   * 1. DID 선택
   * ============================================================
   */
  // 26.12.17 수정 (한승훈)
  // DID 선택 저장 실패 처리
  const handleSelectDid = async (item: DidData) => {
    try {
      await setSelectedDid(item);
    } catch (error) {
      Alert.alert(
        'DID 선택 실패',
        error instanceof Error
          ? error.message
          : 'DID 선택 정보를 저장하지 못했습니다.',
      );
    }
  };

  /**
   * ============================================================
   * 2. 새 DID 생성 (26.12.16 수정)
   * ============================================================
   *
   * 기기 환경에 따라 DID 생성 과정을 분리한다.
   *
   * [1] iOS / Android 실기기
   *
   * FaceCamera 화면 이동
   *          ↓
   * 얼굴 촬영
   *          ↓
   * Face Embedding API 요청
   *          ↓
   * Embedding Vector 이진화
   *          ↓
   * Fuzzy Extractor (Key R, HelperData P 생성)
   *          ↓
   * 결정론적 RSA 공개키 생성
   *          ↓
   * createLocalDid()
   *   ├─ DID 생성
   *   ├─ Ed25519 Key Pair 생성
   *   └─ X25519 Key Pair 생성
   *          ↓
   * RSA Public Key 및 HelperData 결합
   *          ↓
   * Zustand 저장 및 DID 선택
   *          ↓
   * 프로필 화면 복귀
   *
   *
   * [2] Android Emulator (테스트용)
   *
   * createLocalDid()
   *   ├─ DID 생성
   *   ├─ Ed25519 Key Pair 생성
   *   └─ X25519 Key Pair 생성
   *          ↓
   * Zustand 저장 및 DID 선택
   *
   * 얼굴 촬영 / Face API / FE / RSA 과정은 생략한다.
   *
   *
   * [3] 주요 변경 사항
   *
   * - 일반 QR 카메라와 DID 생성용 카메라의 경로를 분리한다.
   * - 생체 정보 처리 성공 후 DID 및 키 쌍을 생성한다.
   * - 개인키를 Navigation Params로 전달하지 않는다.
   * - addDid()를 통해 동일 DID의 중복 저장을 방지한다.
   * - Indy 원장 등록은 registerDid()에서 별도로 수행한다.
   */
  const createDid = async () => {
    if (creating.current || !navigation.isFocused()) {
      return;
    }

    if (Platform.OS !== 'android' || !isAndroidEmulator()) {
      navigation.navigate('FaceCamera');
      return;
    }

    creating.current = true;
    try {
      const item = await createLocalDid('Android 테스트 DID');
      if (!(await useWalletStore.getState().addDid(item))) {
        Alert.alert('생성 실패', '이미 지갑에 있는 DID입니다.');
        return;
      }
      Alert.alert('DID 생성 완료', '에뮬레이터용 테스트 DID를 생성했습니다.');
    } catch (error) {
      Alert.alert(
        '생성 실패',
        error instanceof Error ? error.message : 'DID를 생성하지 못했습니다.',
      );
    } finally {
      creating.current = false;
    }
  };

  /**
   * ============================================================
   * 3. Indy 원장 등록
   * ============================================================
   *
   * 현재 필수 등록 대상:
   *
   * NYM
   * ├─ DID
   * └─ Ed25519 Public Key
   *
   * ATTRIB
   * └─ X25519 Public Key
   *
   *
   * 선택 등록 대상:
   *
   * ATTRIB
   * ├─ RSA Public Key
   * └─ HelperData
   *
   * RSA / HelperData가 없어도 등록을 막지 않는다.
   */
  // ============================================================
  // 26.12.17 수정 (한승훈)
  // 원장 등록 완료 후 기기 등록 상태 저장
  // ============================================================
  const saveRegistrationStatus = async (did: string): Promise<boolean> => {
    try {
      await updateDid(did, {
        isRegistered: true,
      });

      pendingRegistration.delete(did);

      return true;
    } catch {
      pendingRegistration.add(did);

      Alert.alert(
        '기기 저장 실패',
        '원장 등록은 완료되었지만 기기에 등록 상태를 저장하지 못했습니다. 앱을 종료하지 말고 등록 버튼을 다시 눌러 주세요.',
      );

      return false;
    }
  };
  const registerDid = async () => {
    if (!selectedDid) {
      Alert.alert('등록 실패', '선택된 DID가 없습니다.');

      return;
    }

    /**
     * 현재 단계에서 반드시 필요한 키만 검사
     */
    if (!selectedDid.edVerkey) {
      Alert.alert('등록 실패', 'Ed25519 Public Key가 없습니다.');

      return;
    }

    if (!selectedDid.xVerkey) {
      Alert.alert('등록 실패', 'X25519 Public Key가 없습니다.');

      return;
    }

    setIsRegistering(true);

    try {
      // 26.12.17 수정 (한승훈)
      // 이미 원장에 등록된 경우 기기 저장만 재시도
      if (pendingRegistration.has(selectedDid.did)) {
        const saved = await saveRegistrationStatus(selectedDid.did);

        if (saved) {
          Alert.alert(
            '저장 완료',
            'DID 등록 상태가 기기에 정상적으로 저장되었습니다.',
          );
        }

        return;
      }
      /**
       * --------------------------------------------------------
       * Indy Pool 연결
       * --------------------------------------------------------
       */
      console.log('');
      console.log(
        '============================================================',
      );

      console.log('🌐 [DID Register] Indy Pool 연결 시작');

      const pool = await setupIndyPool();

      if (!pool) {
        Alert.alert('등록 실패', 'Indy Pool 연결에 실패했습니다.');

        return;
      }

      console.log('✅ [DID Register] Indy Pool 연결 완료');

      /**
       * --------------------------------------------------------
       * STEP 1
       * NYM 등록
       * --------------------------------------------------------
       */
      console.log('🔄 [Step 1] NYM 트랜잭션 전송 중...');

      console.log(' - DID:', selectedDid.did);

      console.log(' - Ed25519 Public Key exists:', !!selectedDid.edVerkey);

      console.log(
        ' - Ed25519 Public Key length:',
        selectedDid.edVerkey?.length,
      );

      const registerResponse = await registerDID(
        pool,

        /**
         * Trustee DID
         */
        'J4BALc9uEa8F1GCy7uka7f',

        selectedDid.did,

        selectedDid.edVerkey,
      );

      if (!registerResponse) {
        Alert.alert('등록 실패', 'DID(NYM) 등록에 실패했습니다.');

        return;
      }

      console.log('✅ [Step 1] NYM 트랜잭션 완료');

      console.log('⏳ 노드 합의 대기 중 (1.5초)...');

      await sleep(1500);

      /**
       * --------------------------------------------------------
       * RSA Public Key
       * --------------------------------------------------------
       *
       * 현재는 없어도 정상.
       *
       * 존재하는 경우에만 PEM header/footer 제거.
       */
      let formattedRsaKey: string | undefined = selectedDid.rsaPublicKey;

      if (formattedRsaKey) {
        formattedRsaKey = formattedRsaKey
          .replace(/-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----/g, '')
          .replace(/\r?\n|\r/g, '')
          .trim();
      }

      /**
       * --------------------------------------------------------
       * 현재 등록할 ATTRIB 상태 출력
       * --------------------------------------------------------
       */
      console.log('');
      console.log('🔍 [ATTRIB DATA CHECK]');

      console.log(' - X25519 Public Key exists:', !!selectedDid.xVerkey);

      console.log(' - X25519 Public Key length:', selectedDid.xVerkey?.length);

      console.log(' - RSA Public Key exists:', !!formattedRsaKey);

      console.log(' - HelperData exists:', !!selectedDid.helperData);

      /**
       * --------------------------------------------------------
       * STEP 2
       * ATTRIB 등록
       * --------------------------------------------------------
       *
       * 반드시 등록:
       * - X25519 Public Key
       *
       * 있으면 등록:
       * - RSA Public Key
       * - HelperData
       */
      console.log('🔄 [Step 2] ATTRIB 등록 시작');

      const attribResponse = await addPublicKeysToAttrib(
        pool,

        /**
         * Submitter DID
         */
        selectedDid.did,

        /**
         * Target DID
         */
        selectedDid.did,

        /**
         * 필수
         */
        selectedDid.xVerkey,

        /**
         * 선택
         */
        formattedRsaKey,

        /**
         * 기존 함수 구조 유지
         */
        selectedDid.edSecretkey || '',

        /**
         * 선택
         */
        selectedDid.helperData,
      );

      if (!attribResponse) {
        Alert.alert('등록 실패', 'ATTRIB 공개키 등록에 실패했습니다.');

        return;
      }

      console.log('✅ [Step 2] ATTRIB 등록 완료');

      /**
       * --------------------------------------------------------
       * Zustand 등록 상태 업데이트
       * --------------------------------------------------------
       */
      // ============================================================
      // 26.12.17 수정 (한승훈)
      // DID 목록 및 선택된 DID의 등록 상태를 함께 저장
      // ============================================================
      const saved = await saveRegistrationStatus(selectedDid.did);

      if (!saved) {
        return;
      }

      console.log(
        '============================================================',
      );

      console.log('🎉 [DID Register] 원장 등록 완료');

      console.log(' - NYM: ✅');

      console.log(' - X25519 ATTRIB: ✅');

      console.log(` - RSA ATTRIB: ${formattedRsaKey ? '✅' : 'SKIP'}`);

      console.log(` - HelperData: ${selectedDid.helperData ? '✅' : 'SKIP'}`);

      console.log(
        '============================================================',
      );

      Alert.alert(
        '등록 성공',
        `DID(${selectedDid.alias || 'DID'})가 원장에 정상 등록되었습니다!`,
      );
    } catch (error) {
      console.error('❌ [DID Register] 등록 과정 실패:', error);

      const message =
        error instanceof Error
          ? error.message
          : '트랜잭션 중 알 수 없는 오류가 발생했습니다.';

      Alert.alert('등록 실패', message);
    } finally {
      setIsRegistering(false);
    }
  };

  /**
   * ============================================================
   * 4. DID 삭제
   * ============================================================
   */
  // ============================================================
  // 26.12.17 수정 (한승훈)
  // DID 삭제 전 확인 팝업 및 보유 티켓이 있는 DID 삭제 제한
  // ============================================================
  const removeDid = () => {
    if (!selectedDid) {
      return;
    }

    // 삭제 확인 시점의 DID 정보를 유지
    const targetDid = selectedDid.did;
    const targetAlias = selectedDid.alias || 'DID';

    // 1. 원장 등록 중이거나 기기 저장이 완료되지 않은 경우 삭제 제한
    if (isRegistering || pendingRegistration.has(targetDid)) {
      Alert.alert('삭제 불가', 'DID 등록 및 기기 저장을 먼저 완료해 주세요.');

      return;
    }

    // 2. 선택한 DID가 보유한 티켓 확인
    const {vcList} = useWalletStore.getState();

    const ownedTickets = ticketsForDid(vcList, targetDid);

    if (ownedTickets.length > 0) {
      Alert.alert(
        '삭제 불가',
        `현재 DID에 보유 중인 티켓이 ${ownedTickets.length}장 있습니다.\n\n티켓을 보유한 DID는 삭제할 수 없습니다.`,
        [
          {
            text: '확인',
            style: 'default',
          },
        ],
      );

      return;
    }

    // 3. 사용자에게 DID 삭제 여부 확인
    Alert.alert(
      'DID 삭제 확인',
      `'${targetAlias}'를 삭제하시겠습니까?\n\n${targetDid}\n\n삭제하면 이 기기에 저장된 DID와 개인키가 제거되며 앱에서 복구할 수 없습니다.`,
      [
        {
          text: '취소',
          style: 'cancel',
        },
        {
          text: '삭제',
          style: 'destructive',

          onPress: async () => {
            try {
              // 4. Store에서 최신 티켓 보유 여부 재확인 후 삭제
              await deleteDid(targetDid);

              console.log('✅ [DID Delete] DID 삭제 완료:', targetDid);

              Alert.alert('삭제 성공', `'${targetAlias}'가 삭제되었습니다.`);
            } catch (error) {
              console.error('❌ [DID Delete] 삭제 실패:', error);

              Alert.alert(
                '삭제 실패',
                error instanceof Error
                  ? error.message
                  : 'DID 삭제 중 오류가 발생했습니다.',
              );
            }
          },
        },
      ],
      {
        cancelable: false,
      },
    );
  };
  // ============================================================
  // 26.12.17 수정 (한승훈)
  // DID 삭제 전 확인 팝업 및 보유 티켓이 있는 DID 삭제 제한
  // ============================================================

  /**
   * ============================================================
   * 5. DID Alias 수정
   * ============================================================
   */
  // ============================================================
  // 26.12.17 수정 (한승훈)
  // DID 별칭 변경 및 선택 상태 동시 저장
  // ============================================================
  const updateAlias = async (newAlias: string) => {
    if (!selectedDid) {
      throw new Error('선택된 DID가 없습니다.');
    }

    const alias = newAlias.trim();

    if (!alias) {
      throw new Error('별칭을 입력해 주세요.');
    }

    try {
      await updateDid(selectedDid.did, {
        alias,
      });

      console.log('✅ [DID Alias] 별칭 수정 완료');
    } catch (error) {
      console.error('❌ [DID Alias] 별칭 수정 실패:', error);

      throw error;
    }
  };

  /**
   * ============================================================
   * Hook Export
   * ============================================================
   */
  return {
    didList,
    selectedDid,
    isRegistering,

    handleSelectDid,
    createDid,
    registerDid,
    removeDid,
    updateAlias,
  };
};
