import React from 'react';
import {ActivityIndicator, Button, StyleSheet, Text, View} from 'react-native';
import {useWalletRestore, useWalletStore} from './src/store/useWalletStore';
import {NavigationContainer} from '@react-navigation/native';
import RootNavigator from './src/navigation/RootNavigator';
import {navigationRef} from './src/navigation/navigationRef';
import {useFcmNotification} from './src/hooks/useFcmNotification';

// 딥링크 구성
const linking = {
  prefixes: ['uxmwallet://'],
  config: {
    screens: {
      Auth: 'auth',
    },
  },
};

function App() {
  // FCM 알림 수신 훅 실행
  useFcmNotification();
  const phase = useWalletRestore(state => state.phase);

  // 알림은 먼저 받고 지갑 복원이 끝나면 화면과 발급 처리를 시작
  if (phase !== 'ready') {
    return (
      <View style={styles.container}>
        {phase === 'loading' ? (
          <>
            <ActivityIndicator />
            <Text style={styles.message}>지갑을 불러오고 있습니다.</Text>
          </>
        ) : (
          <>
            <Text style={styles.message}>
              저장된 지갑을 읽지 못했습니다. 기존 데이터를 보호하기 위해 지갑
              변경을 중지했습니다.
            </Text>
            <Text style={styles.message}>
              기기 잠금을 해제한 뒤 다시 시도하세요. 앱을 삭제하거나 데이터를
              초기화하지 마세요.
            </Text>
            <Button
              title="다시 불러오기"
              onPress={() => {
                if (useWalletRestore.getState().phase === 'failed') {
                  useWalletStore.persist.rehydrate();
                }
              }}
            />
          </>
        )}
      </View>
    );
  }

  return (
    <NavigationContainer linking={linking} ref={navigationRef}>
      <RootNavigator />
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 28,
  },
  message: {textAlign: 'center', marginVertical: 16, lineHeight: 23},
});

export default App;
