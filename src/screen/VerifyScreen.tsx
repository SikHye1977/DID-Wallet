import React, {useCallback, useEffect, useRef, useState} from 'react';

import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import {useNavigation, useRoute} from '@react-navigation/native';

import {SafeAreaView} from 'react-native-safe-area-context';
import Ionicons from 'react-native-vector-icons/Ionicons';

import {useWalletStore} from '../store/useWalletStore';
import {
  isCurrentTicket,
  presentationCredential,
  readTicket,
} from '../utils/VCVP/ticket';
import {
  checkRequestObject,
  prepareVerification,
  verificationMessage,
} from '../utils/VCVP/purchaser';

import {createVP} from '../utils/VCVP/createVP';

import {
  requestVerificationObject,
  submitPresentation,
  submitHolderAuth,
} from '../utils/VCVP/verifierApi';

import {decrypt_verifier_challenge} from '../utils/did/DIDAuth';

type VerifyRouteParams = {
  vc: any;
  requestUri: string;
};

type VerificationStatus =
  | 'PREPARING'
  | 'REQUEST_OBJECT'
  | 'SCHEMA_CHECK'
  | 'VP_GENERATION'
  | 'VP_SUBMISSION'
  | 'VP_VERIFIED'
  | 'DID_AUTH_DECRYPTING'
  | 'DID_AUTH_SUBMITTING'
  | 'DID_AUTH_SUCCESS'
  | 'FAILED';

export default function VerifyScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();

  const {vc, requestUri} = (route.params ?? {}) as VerifyRouteParams;

  const selectedDid = useWalletStore(state => state.selectedDid);

  const [status, setStatus] = useState<VerificationStatus>('PREPARING');

  const [statusText, setStatusText] =
    useState('티켓 검증을 준비하고 있습니다.');

  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const started = useRef(false);
  const mounted = useRef(false);

  const startVerification = useCallback(async () => {
    if (started.current) {
      return;
    }

    started.current = true;

    try {
      // =====================================================
      // 0. 기본 데이터 확인
      // =====================================================

      if (!vc) {
        throw new Error('검증할 VC가 전달되지 않았습니다.');
      }

      if (!requestUri) {
        throw new Error('Verifier request_uri가 없습니다.');
      }

      if (!selectedDid) {
        throw new Error('현재 선택된 DID가 없습니다.');
      }

      const ticket = readTicket(vc);
      const checkTicket = () => {
        const wallet = useWalletStore.getState();
        if (
          !mounted.current ||
          wallet.selectedDid?.did !== selectedDid.did ||
          !isCurrentTicket(vc, wallet)
        ) {
          throw new Error(
            '선택한 DID 또는 티켓이 변경되었습니다. 다시 선택해 주세요.',
          );
        }
      };
      if (!ticket) {
        throw new Error('VC의 소유 DID 또는 티켓 번호가 유효하지 않습니다.');
      }
      checkTicket();
      // 1. VC의 대표구매자와 서명할 소유자를 구분한다.
      const expected = prepareVerification(ticket, selectedDid.did);
      const {holderDid} = expected.body;

      // 2. 검증에 필요한 세 필드만 보낸다.
      setStatus('REQUEST_OBJECT');
      setStatusText('Verifier에 검증 요청 정보를 확인하고 있습니다.');
      const requestObject = await requestVerificationObject(
        requestUri,
        expected.body,
      );

      checkTicket();
      // 3. 서버가 지정한 역할과 스키마를 확인한 뒤 서명한다.
      setStatus('SCHEMA_CHECK');
      setStatusText('구매자 역할과 티켓 Schema를 확인하고 있습니다.');
      checkRequestObject(expected, requestObject);

      // =====================================================
      // 4. VP 생성
      // =====================================================

      setStatus('VP_GENERATION');

      setStatusText('Verifiable Presentation을 생성하고 있습니다.');

      /**
       * VC 자체는 절대 수정하지 않는다.
       *
       * Issuer가 발급한 VC + proof를
       * 그대로 VP에 포함한다.
       */
      const vp = await createVP(presentationCredential(vc), selectedDid);

      console.log('✅ [VP] 생성 완료');

      // =====================================================
      // 5. VP 제출
      // =====================================================

      setStatus('VP_SUBMISSION');

      setStatusText('Verifier에 VP를 제출하고 있습니다.');

      checkTicket();
      const presentationResult = await submitPresentation(
        requestObject.presentationSubmissionURL,
        vp,
      );

      checkTicket();

      // =====================================================
      // 6. isValid 확인
      // =====================================================

      if (!presentationResult.isValid) {
        throw new Error(
          'Verifier가 해당 VP를 유효하지 않은 것으로 판정했습니다.',
        );
      }

      console.log('✅ [Verifier] VP 검증 성공');
      console.log(' - requestId:', presentationResult.requestId);

      // =====================================================
      // 7. Holder DID-Auth 정보 확인
      // =====================================================

      setStatus('VP_VERIFIED');
      setStatusText('VP 검증에 성공했습니다. Holder DID 인증을 준비합니다.');

      if (!presentationResult.challenge) {
        throw new Error(
          'Verifier 응답에 Holder DID-Auth Challenge가 없습니다.',
        );
      }

      if (!presentationResult.DIDAuthURL) {
        throw new Error('Verifier 응답에 DIDAuthURL이 없습니다.');
      }

      // =====================================================
      // 8. Verifier Challenge 복호화
      // =====================================================

      setStatus('DID_AUTH_DECRYPTING');

      setStatusText('Holder DID 인증 Challenge를 복호화하고 있습니다.');

      checkTicket();
      const decryptedChallenge = await decrypt_verifier_challenge(
        presentationResult.challenge,
        selectedDid.xSecretkey,
      );

      if (!decryptedChallenge) {
        throw new Error('Verifier Challenge 복호화에 실패했습니다.');
      }

      console.log('✅ [Verifier DID-Auth] Challenge 복호화 완료');

      // =====================================================
      // 9. Holder DID-Auth 응답 전송
      // =====================================================

      setStatus('DID_AUTH_SUBMITTING');

      setStatusText('Verifier에 Holder DID 인증 결과를 전송하고 있습니다.');

      checkTicket();
      const holderAuthResult = await submitHolderAuth(
        presentationResult.DIDAuthURL,
        {
          decrypted_challenge: decryptedChallenge,

          holder_did: holderDid,
        },
      );

      checkTicket();

      console.log(' - requestId:', holderAuthResult.requestId);

      console.log(' - result:', holderAuthResult.result);

      // =====================================================
      // 10. Holder DID-Auth 결과 확인
      // =====================================================

      if (!holderAuthResult.result) {
        throw new Error('Verifier가 Holder DID 인증을 실패로 판정했습니다.');
      }

      setStatus('DID_AUTH_SUCCESS');

      setStatusText('VP 검증과 Holder DID 인증이 완료되었습니다.');

      console.log('✅ [Verifier] VP + Holder DID-Auth 성공');
    } catch (error) {
      if (!mounted.current) {
        return;
      }
      setErrorMessage(verificationMessage(error));
      setStatus('FAILED');

      setStatusText('티켓 검증에 실패했습니다.');
    }
  }, [vc, requestUri, selectedDid]);

  useEffect(() => {
    mounted.current = true;
    startVerification();
    return () => {
      mounted.current = false;
    };
  }, [startVerification]);

  // ============================================================
  // 26.12.17 수정 (한승훈)
  // VP 검증 및 Holder DID 인증 성공 시 검증용 카메라 스택 제거
  // ============================================================
  React.useLayoutEffect(() => {
    // 검증 중이거나 실패한 경우 기존 스택 유지
    if (status !== 'DID_AUTH_SUCCESS') {
      return;
    }

    const state = navigation.getState();
    const {routes, index} = state;

    // 현재 검증 화면이 스택 최상단인지 확인
    if (routes[index]?.key !== route.key) {
      return;
    }

    // TicketDetail → VerifyCamera → Verify 경로에서만 처리
    if (
      routes[index - 1]?.name !== 'VerifyCamera' ||
      routes[index - 2]?.name !== 'TicketDetail'
    ) {
      return;
    }

    // 기존 내비게이션 스택을 복사한 뒤 VerifyCamera만 제거
    const updatedRoutes = [...routes];
    updatedRoutes.splice(index - 1, 1);

    // 현재 Verify 화면과 기존 TicketDetail 화면은 유지
    navigation.reset({
      ...state,
      index: index - 1,
      routes: updatedRoutes,
    });
  }, [status, navigation, route.key]);
  // ============================================================
  // 26.12.17 수정 (한승훈)
  // VP 검증 및 Holder DID 인증 성공 시 검증용 카메라 스택 제거
  // ============================================================

  const isLoading = status !== 'DID_AUTH_SUCCESS' && status !== 'FAILED';

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={22} color="#0f172a" />
        </TouchableOpacity>

        <Text style={styles.headerTitle}>티켓 검증</Text>

        <View style={styles.headerSpacer} />
      </View>

      {/* Content */}
      <View style={styles.content}>
        {isLoading && (
          <>
            <ActivityIndicator size="large" color="#2563eb" />

            <Text style={styles.statusTitle}>티켓 검증 중</Text>

            <Text style={styles.statusText}>{statusText}</Text>
          </>
        )}

        {status === 'DID_AUTH_SUCCESS' && (
          <>
            <View style={styles.successIcon}>
              <Ionicons name="checkmark" size={42} color="#ffffff" />
            </View>

            <Text style={styles.statusTitle}>Holder 인증 성공</Text>

            <Text style={styles.statusText}>{statusText}</Text>

            <Text style={styles.description}>
              Verifiable Presentation 검증과 Holder DID 인증이 정상적으로
              완료되었습니다.
            </Text>
          </>
        )}

        {status === 'FAILED' && (
          <>
            <View style={styles.errorIcon}>
              <Ionicons name="close" size={42} color="#ffffff" />
            </View>

            <Text style={styles.statusTitle}>검증 실패</Text>

            <Text style={styles.errorMessage}>{errorMessage}</Text>

            <TouchableOpacity
              style={styles.retryButton}
              onPress={() => {
                navigation.goBack();
              }}>
              <Text style={styles.retryButtonText}>QR 다시 스캔</Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',

    paddingHorizontal: 16,
    paddingVertical: 12,

    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',

    backgroundColor: '#ffffff',
  },

  backButton: {
    padding: 6,
  },

  headerTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#0f172a',
  },

  headerSpacer: {
    width: 34,
  },

  content: {
    flex: 1,

    justifyContent: 'center',
    alignItems: 'center',

    paddingHorizontal: 32,
  },

  statusTitle: {
    marginTop: 20,

    fontSize: 20,
    fontWeight: 'bold',

    color: '#0f172a',

    textAlign: 'center',
  },

  statusText: {
    marginTop: 10,

    fontSize: 14,

    color: '#64748b',

    lineHeight: 21,

    textAlign: 'center',
  },

  description: {
    marginTop: 14,

    fontSize: 13,

    color: '#94a3b8',

    lineHeight: 20,

    textAlign: 'center',
  },

  successIcon: {
    width: 76,
    height: 76,

    borderRadius: 38,

    backgroundColor: '#10b981',

    justifyContent: 'center',
    alignItems: 'center',
  },

  errorIcon: {
    width: 76,
    height: 76,

    borderRadius: 38,

    backgroundColor: '#ef4444',

    justifyContent: 'center',
    alignItems: 'center',
  },

  errorMessage: {
    marginTop: 12,

    fontSize: 14,

    color: '#ef4444',

    lineHeight: 21,

    textAlign: 'center',
  },

  retryButton: {
    marginTop: 24,

    paddingHorizontal: 24,
    paddingVertical: 12,

    borderRadius: 10,

    backgroundColor: '#2563eb',
  },

  retryButtonText: {
    color: '#ffffff',

    fontSize: 14,

    fontWeight: 'bold',
  },
});
