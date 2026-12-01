import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Platform } from 'react-native';
import { StoreProvider } from '../lib/store';
import { useTheme } from '../lib/theme';

// В веб-версии значок «назад» из пакета лежит отдельным файлом, а встроенная картинка не требует загрузки файлов
// (так страница работает и одним HTML-файлом). Цвет задаёт tintColor заголовка.
const WEB_BACK_ICON = {
  uri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEgAAABICAYAAABV7bNHAAABoUlEQVR42u2bMUoDQRhG35rUnkO8goUE7QVPYC82Vla2qdKnULCztdMLWXkBTXYTm39hiJslgSRuMu/BsDAJZHn5Zlj+fxZERERERERk1xR7dr9HMQBmMSToLRG28x/tqpwKOAVugHPgB/gMSfOck9OP6y3wHTLq8birJHVdzn0ImQGTGFXMDfZsNWxNzjQE1empJY0Xvq+cZK4CnnMTtIqcOkFz4CqnJbaunJecNul15bzGg+7RHj7w7kQOylGOcpSjHOUoRznKUQ6HXiZVToucO+WwtJh+ElKqJXKqHOWk+85Dkp5lcp6Sdk7R1X/6P6g7EV+RrqxqyukSK2O0LbFRkryi6824TaWjF+kogcu49ho6uyVwBhwDHyFpnls3dNSyF6XznU0SW+z9K2kFSX0lKUlJSlKSkpSkJCVtVFJPSatJQknNVcihkpolzZL5gZKaJdU17izPKDZJmiwU3bI9o9gmqQwx01zPKLbVk4YNy2y87dp6sSeSilheF8B1JOsdeIvPsn4VgZaUFL4OxZ8ad5E0BipzIyIiIiIicnj8ArC0kCSc1rOFAAAAAElFTkSuQmCC',
};

function Shell() {
  const c = useTheme();
  return (
    <>
      <StatusBar style="auto" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: c.surface },
          headerTintColor: c.fg,
          headerTitleStyle: { fontWeight: '700' },
          headerShadowVisible: false,
          headerBackTitle: 'Назад',
          contentStyle: { backgroundColor: c.bg },
          ...(Platform.OS === 'web' ? { headerBackImageSource: WEB_BACK_ICON } : {}),
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="module/[id]" options={{ title: 'Модуль' }} />
        <Stack.Screen name="rhythm/[id]" options={{ title: 'Ритм' }} />
        <Stack.Screen name="piece/[inst]/[n]" options={{ title: 'Упражнение' }} />
        <Stack.Screen name="reading" options={{ title: 'Как читать ноты' }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}
