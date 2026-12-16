import React, {useState} from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import {useRoute, RouteProp, useNavigation} from '@react-navigation/native';
import {SafeAreaView} from 'react-native-safe-area-context';
import Ionicons from 'react-native-vector-icons/Ionicons';

import {useWalletStore} from '../store/useWalletStore';
import {readTicket, sameOwner, ticketTitle} from '../utils/VCVP/ticket';
import {purchaserOf, roleLabel} from '../utils/VCVP/purchaser';

import type {
  WalletNavigationProp,
  RootStackParamList,
} from '../types/navigation';

export default function TicketDetailScreen() {
  const route = useRoute<RouteProp<RootStackParamList, 'TicketDetail'>>();
  // 26.12.16 수정 ==> navigation 교체
  const navigation = useNavigation<WalletNavigationProp>();
  const selectedDid = useWalletStore(state => state.selectedDid);
  const originalKey = readTicket(route.params.vc)?.key;
  // 상세 화면을 연 동안 재발급된 경우에도 현재 지갑에 있는 원문을 표시한다.
  const vc = useWalletStore(state =>
    state.vcList.find(
      item => originalKey && readTicket(item)?.key === originalKey,
    ),
  );
  const [showJsonRaw, setShowJsonRaw] = useState(false);
  const ticket = readTicket(vc);
  if (!ticket || !sameOwner(ticket.ownerDid, selectedDid?.did)) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backIconButton}
            onPress={() => navigation.goBack()}>
            <Ionicons name="arrow-back" size={22} color="#0f172a" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>
            현재 지갑에서 티켓을 찾을 수 없습니다.
          </Text>
        </View>
      </SafeAreaView>
    );
  }
  const buyer = purchaserOf(ticket);
  const openCameraComponent = () => {
    navigation.navigate('VerifyCamera', {
      ownerDid: ticket.ownerDid,
      ticketNumber: ticket.ticketNumber,
    });
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backIconButton}
          onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={22} color="#0f172a" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>티켓 상세 정보</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* 상단 티켓 카드 메인 뷰 */}
        <View style={styles.ticketCard}>
          <Text style={styles.issuerTag}>{ticketTitle(ticket)}</Text>
          <Text style={styles.ticketNoText}>No. {ticket.ticketNumber}</Text>

          <View style={styles.infoGrid}>
            <View style={styles.infoItem}>
              <Text style={styles.infoLabel}>내 역할</Text>
              <Text style={styles.infoValue}>{roleLabel(buyer.role)}</Text>
            </View>

            <View style={styles.infoItem}>
              <Text style={styles.infoLabel}>저장 상태</Text>
              <Text style={[styles.infoValue, styles.stored]}>
                지갑에 저장됨
              </Text>
            </View>
          </View>
          <Text style={styles.didLabel}>소유자 DID</Text>
          <Text selectable style={styles.infoValue}>
            {ticket.ownerDid}
          </Text>
          {buyer.role !== null ? (
            <>
              <Text style={styles.didLabel}>대표구매자 DID</Text>
              <Text selectable style={styles.infoValue}>
                {buyer.primaryPurchaserDid}
              </Text>
              {buyer.role === 'COMPANION' && (
                <Text style={styles.notice}>
                  대표구매자가 먼저 입장 검증을 완료해야 합니다.
                </Text>
              )}
            </>
          ) : (
            <Text style={styles.notice}>{buyer.reason}</Text>
          )}
        </View>

        {/* JSON 원문 아코디언 */}
        <TouchableOpacity
          style={styles.accordionHeader}
          onPress={() => setShowJsonRaw(!showJsonRaw)}>
          <Text style={styles.accordionTitle}>
            Verifiable Credential 원문 (JSON)
          </Text>
          <Ionicons
            name={showJsonRaw ? 'chevron-up' : 'chevron-down'}
            size={18}
            color="#64748b"
          />
        </TouchableOpacity>

        {showJsonRaw && (
          <View style={styles.jsonBox}>
            <Text style={styles.jsonText}>{JSON.stringify(vc, null, 2)}</Text>
          </View>
        )}
      </ScrollView>

      {/* 하단 버튼 */}
      <View style={styles.bottomButtons}>
        <TouchableOpacity
          disabled={buyer.role === null}
          style={[styles.primaryButton, buyer.role === null && styles.disabled]}
          onPress={openCameraComponent}>
          <Ionicons name="qr-code-outline" size={20} color="#ffffff" />
          <Text style={styles.primaryButtonText}>
            {buyer.role === null
              ? '구매자 정보 확인 필요'
              : '티켓 검증 및 오프라인 입장'}
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  didLabel: {marginTop: 16, fontSize: 12, color: '#64748b'},
  notice: {marginTop: 14, color: '#92400e', lineHeight: 21},
  headerSpacer: {width: 32},
  stored: {color: '#10b981'},
  safeArea: {flex: 1, backgroundColor: '#f8fafc'},
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  backIconButton: {
    padding: 6,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#0f172a',
  },
  scrollContent: {padding: 20},
  ticketCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 20,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  issuerTag: {
    fontSize: 12,
    fontWeight: '800',
    color: '#2563eb',
    letterSpacing: 0.5,
  },
  ticketNoText: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#0f172a',
    marginVertical: 8,
  },
  infoGrid: {
    flexDirection: 'row',
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderColor: '#f1f5f9',
  },
  infoItem: {
    flex: 1,
  },
  infoLabel: {
    fontSize: 11,
    color: '#94a3b8',
    fontWeight: '600',
    marginBottom: 2,
  },
  infoValue: {
    fontSize: 14,
    fontWeight: '700',
    color: '#334155',
  },
  accordionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  accordionTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
  },
  jsonBox: {
    backgroundColor: '#0f172a',
    padding: 16,
    borderRadius: 12,
    marginTop: 8,
  },
  jsonText: {
    fontSize: 11,
    fontFamily: 'Platform',
    color: '#38bdf8',
  },
  bottomButtons: {
    padding: 20,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderColor: '#e2e8f0',
  },
  disabled: {opacity: 0.5},
  primaryButton: {
    backgroundColor: '#2563eb',
    paddingVertical: 16,
    borderRadius: 12,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: 'bold',
  },
});
