import type {DidData} from '../../types/did';
import {generateSeparateKeyPairs} from './DIDGenerator';

export async function createLocalDid(alias: string): Promise<DidData> {
  const keys = await generateSeparateKeyPairs();
  if (
    !keys?.did ||
    !keys.edPublicKey ||
    !keys.edPrivateKey ||
    !keys.x25519PublicKey ||
    !keys.x25519PrivateKey
  ) {
    throw new Error('DID 또는 필수 키 생성 결과가 누락되었습니다.');
  }

  return {
    did: keys.did,
    edVerkey: keys.edPublicKey,
    edSecretkey: keys.edPrivateKey,
    xVerkey: keys.x25519PublicKey,
    xSecretkey: keys.x25519PrivateKey,
    alias,
    createdAt: Date.now(),
    isRegistered: false,
  };
}
