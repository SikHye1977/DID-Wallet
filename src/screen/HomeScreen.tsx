// src/screen/HomeScreen.tsx
import React, {useState, useEffect} from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  FlatList,
  Alert,
  ActivityIndicator,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import Ionicons from 'react-native-vector-icons/Ionicons';
import VCcard from '../component/Ticket/VCcard';
import {useWalletStore, waitForWallet} from '../store/useWalletStore';
import {processVcRequest, useVcRequests} from '../store/useVcRequests';
import {getVC} from '../utils/VCVP/getVC';
import {readTicket, ticketsForDid} from '../utils/VCVP/ticket';

export default function HomeScreen() {
  const {selectedDid, vcList, addVc, removeVc} = useWalletStore();
  const filteredVcList = ticketsForDid(vcList, selectedDid?.did);
  const [isDeleteMode, setIsDeleteMode] = useState(false);
  const request = useVcRequests(state => state.queue[0]);
  const loading = !!request;

  useEffect(() => {
    setIsDeleteMode(false);
  }, [selectedDid?.did, request]);

  useEffect(() => {
    if (!request) {
      return;
    }

    const receive = async (url: string) => {
      try {
        await waitForWallet();
        const vc = await getVC(url);
        const result = await addVc(vc);
        if (result === 'existing') {
          Alert.alert('이미 저장된 티켓', '같은 티켓이 지갑에 있습니다.');
        } else if (result === 'updated') {
          Alert.alert(
            '티켓 갱신 완료',
            '재발급된 VC로 기존 티켓을 갱신했습니다.',
          );
        } else {
          Alert.alert('발급 완료', '새로운 VC 티켓을 지갑에 저장했습니다.');
        }
      } catch (error) {
        Alert.alert(
          '발급 오류',
          error instanceof Error
            ? error.message
            : '티켓을 저장하지 못했습니다.',
        );
      }
    };

    // 같은 URL이라도 사용자가 새로 요청하면 새로운 request 객체가 들어온다.
    processVcRequest(request, receive);
  }, [request, addVc]);

  const handleDeleteTicket = (vc: unknown) => {
    const ticket = readTicket(vc);
    if (!ticket) {
      return;
    }
    Alert.alert(
      '삭제 확인',
      `티켓 [${ticket.ticketNumber}]을 이 지갑에서 삭제하시겠습니까?`,
      [
        {text: '취소', style: 'cancel'},
        {
          text: '삭제',
          style: 'destructive',
          onPress: async () => {
            try {
              await removeVc(vc);
              setIsDeleteMode(false);
            } catch (error) {
              Alert.alert(
                '삭제 오류',
                error instanceof Error
                  ? error.message
                  : '티켓을 삭제하지 못했습니다.',
              );
            }
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* 지갑 헤더 */}
      <View style={styles.headerContainer}>
        <View>
          <Text style={styles.headerTitle}>MY TICKETS</Text>
          <Text style={styles.headerSubtitle}>
            {selectedDid ? selectedDid.alias : '지갑 미선택'}
          </Text>
        </View>

        <View style={styles.headerActions}>
          {filteredVcList.length > 0 && (
            <TouchableOpacity
              style={[
                styles.editButton,
                isDeleteMode && styles.editButtonActive,
              ]}
              onPress={() => setIsDeleteMode(!isDeleteMode)}>
              <Ionicons
                name={isDeleteMode ? 'checkmark-outline' : 'trash-outline'}
                size={18}
                color={isDeleteMode ? '#ffffff' : '#64748b'}
              />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* DID 정보 칩 */}
      {selectedDid && (
        <View style={styles.didChip}>
          <View style={styles.activeDot} />
          <Text style={styles.didText} numberOfLines={1} ellipsizeMode="middle">
            {selectedDid.did}
          </Text>
        </View>
      )}

      {/* 로딩 표시 */}
      {loading && (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="small" color="#2563eb" />
          <Text style={styles.loadingText}>VC 데이터를 조회하는 중...</Text>
        </View>
      )}

      {/* 빈 상태 및 필터링된 리스트 */}
      {!loading && filteredVcList.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="ticket-outline" size={56} color="#cbd5e1" />
          <Text style={styles.emptyTitle}>보유한 티켓이 없습니다</Text>
          <Text style={styles.emptyDesc}>
            선택하신 DID ({selectedDid?.alias || '미선택'})에 소유된 VC 티켓이
            없습니다.
          </Text>
        </View>
      ) : (
        // 26.12.16 수정
        <FlatList
          data={filteredVcList}
          keyExtractor={(item, index) =>
            String(readTicket(item)?.key) + '_' + index
          }
          renderItem={({item, index}) => (
            <VCcard
              index={index}
              vc={item}
              isDeleteMode={isDeleteMode}
              onDeletePress={() => handleDeleteTicket(item)}
            />
          )}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
    paddingHorizontal: 20,
  },
  headerContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 8,
  },
  headerTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#2563eb',
    letterSpacing: 1,
  },
  headerSubtitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#0f172a',
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  editButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#e2e8f0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  editButtonActive: {
    backgroundColor: '#ef4444',
  },
  didChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    alignSelf: 'flex-start',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 6,
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#22c55e',
  },
  didText: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '600',
    maxWidth: 240,
  },
  loadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    gap: 8,
  },
  loadingText: {
    fontSize: 13,
    color: '#2563eb',
    fontWeight: '500',
  },
  scrollContent: {
    paddingBottom: 30,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingBottom: 60,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: 'bold',
    color: '#334155',
    marginTop: 12,
  },
  emptyDesc: {
    fontSize: 13,
    color: '#94a3b8',
    marginTop: 6,
    textAlign: 'center',
    paddingHorizontal: 20,
    lineHeight: 18,
  },
});
