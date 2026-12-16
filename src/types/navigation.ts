import {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {NavigatorScreenParams, NavigationProp} from '@react-navigation/native';
import {BottomTabNavigationProp} from '@react-navigation/bottom-tabs';

// 1. 하단 탭 내비게이터 파라미터 타입
export type MainTabParamList = {
  Home: undefined; // 👈 targetUrl을 받아들일 수 있도록 수정 // 26.12.16 수정 ==> targetUrl 수신 분리
  // 26.12.16 수정 == 화면별로 받을 수 있는 값 제한
  Camera: undefined;
  Profile: undefined;
};

// 2. 최상위 루트 스택 내비게이터 파라미터 타입
export type RootStackParamList = {
  MainTabs: NavigatorScreenParams<MainTabParamList>;
  Auth: {authRequestId?: string} | undefined;
  Test: undefined;
  TicketDetail: {vc: any};
  // 26.12.16 수정 == 화면별로 받을 수 있는 값 제한
  FaceCamera: undefined;
  VerifyCamera: {ownerDid: string; ticketNumber: string};
  Verify: {
    vc: any;
    requestUri: string;
  };
};

// 26.12.16 수정 == 화면별로 받을 수 있는 값 제한
export type WalletNavigationProp = NavigationProp<
  RootStackParamList & MainTabParamList
>;

// 3. Navigation Prop 타입
export type HomeScreenNavigationProp = NativeStackNavigationProp<
  RootStackParamList & MainTabParamList
>;

export type CameraScreenNavigationProp = BottomTabNavigationProp<
  MainTabParamList,
  'Camera'
>;

export type ProfileScreenNavigationProp = BottomTabNavigationProp<
  MainTabParamList,
  'Profile'
>;
