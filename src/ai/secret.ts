/** Ключ нейросети хранится только на телефоне, в защищённом хранилище системы (Keychain на iOS, Keystore на Android). */
import * as SecureStore from 'expo-secure-store';

const K = 'musicmaster.llm.key';

/** Хранится ли ключ между запусками */
export const secretsPersist = true;

export async function loadKey(): Promise<string> {
  try {
    return (await SecureStore.getItemAsync(K)) ?? '';
  } catch {
    return '';
  }
}

export async function saveKey(v: string): Promise<boolean> {
  try {
    if (v) await SecureStore.setItemAsync(K, v);
    else await SecureStore.deleteItemAsync(K);
    return true;
  } catch {
    return false;
  }
}
