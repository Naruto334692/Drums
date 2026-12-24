import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AppHeader, TeacherProvider } from '../components/Teacher';
import { StoreProvider } from '../lib/store';
import { CacheCleanupProvider } from '../lib/cacheCleanup';
import { useTheme } from '../lib/theme';

function Shell() {
  const c = useTheme();
  return (
    <>
      <StatusBar style={c.darkMode ? 'light' : 'dark'} />
      <Stack screenOptions={{ header: (p) => <AppHeader {...p} />, contentStyle: { backgroundColor: c.bg } }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="quick" options={{ title: 'Быстрый доступ' }} />
        <Stack.Screen name="electronic" options={{ title: 'Электронные инструменты' }} />
        <Stack.Screen name="vocal" options={{ title: 'Школа вокала' }} />
        <Stack.Screen name="vocal/[id]" options={{ title: 'Урок вокала' }} />
        <Stack.Screen name="rhythm-course" options={{ title: 'Чувство ритма' }} />
        <Stack.Screen name="module/[id]" options={{ title: 'Модуль' }} />
        <Stack.Screen name="lesson-resource" options={{ title: 'Учебный материал' }} />
        <Stack.Screen name="rhythm/[id]" options={{ title: 'Ритм' }} />
        <Stack.Screen name="piece/[inst]/[n]" options={{ title: 'Упражнение' }} />
        <Stack.Screen name="reading" options={{ title: 'Как читать ноты' }} />
        <Stack.Screen name="notation" options={{ title: 'Ноты барабанщика' }} />
        <Stack.Screen name="tuner" options={{ title: 'Тюнер' }} />
        <Stack.Screen name="track" options={{ title: 'Играй под трек' }} />
        <Stack.Screen name="trim" options={{ title: 'Аудиотриммер' }} />
        <Stack.Screen name="course" options={{ title: 'Курс барабанов' }} />
        <Stack.Screen name="plan" options={{ title: 'План на 12 недель' }} />
        <Stack.Screen name="help" options={{ title: 'Инструкция' }} />
        <Stack.Screen name="ai" options={{ title: 'Настройки ИИ' }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <StoreProvider>
      <TeacherProvider>
        <CacheCleanupProvider>
          <Shell />
        </CacheCleanupProvider>
      </TeacherProvider>
    </StoreProvider>
  );
}
