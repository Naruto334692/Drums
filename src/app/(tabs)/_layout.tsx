import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../../components/Icon';
import { AppHeader } from '../../components/Teacher';
import { MONO, useTheme } from '../../lib/theme';

// Стандартная высота панели (49) мала для иконки 24 и подписи: подпись сжималась и обрезалась.
const TAB_BAR_HEIGHT = 60;

export default function TabsLayout() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      backBehavior="history"
      screenOptions={{
        lazy: true,
        freezeOnBlur: true,
        tabBarHideOnKeyboard: true,
        header: (p) => <AppHeader {...p} />,
        // при заданной высоте нижний отступ под жестовую полосу нужно добавить самим
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.ink, borderTopWidth: 2, height: TAB_BAR_HEIGHT + insets.bottom },
        tabBarActiveTintColor: c.ink,
        tabBarInactiveTintColor: c.muted,
        tabBarLabelStyle: { fontSize: 10.5, fontWeight: '800', fontFamily: MONO, letterSpacing: 0.4, textTransform: 'uppercase' },
        sceneStyle: { backgroundColor: c.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Music Master', tabBarLabel: 'Главная', tabBarIcon: ({ color, size }) => <Icon name="home" color={color} size={size} /> }} />
      <Tabs.Screen name="library" options={{ title: 'Упражнения', tabBarLabel: 'Каталог', tabBarIcon: ({ color, size }) => <Icon name="library" color={color} size={size} /> }} />
      <Tabs.Screen name="studio" options={{ title: 'Студия', tabBarLabel: 'Студия', tabBarIcon: ({ color, size }) => <Icon name="studio" color={color} size={size} /> }} />
      <Tabs.Screen name="search" options={{ title: 'Умный поиск', tabBarLabel: 'Поиск', tabBarIcon: ({ color, size }) => <Icon name="search" color={color} size={size} /> }} />
      <Tabs.Screen name="more" options={{ title: 'Ещё', tabBarLabel: 'Ещё', tabBarIcon: ({ color, size }) => <Icon name="more" color={color} size={size} /> }} />
    </Tabs>
  );
}
