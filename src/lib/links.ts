import { Linking } from 'react-native';

/** Открывает ссылку в браузере телефона. Ошибка (нет браузера, нет сети) не должна ронять экран. */
export function openLink(url: string): void {
  Linking.openURL(url).catch(() => undefined);
}
