import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../../components/Icon';
import { useTheme } from '../../lib/theme';

// Стандартная высота панели (49) мала для иконки 24 и подписи 12: подпись сжималась и обрезалась.
const TAB_BAR_HEIGHT = 60;

export default function TabsLayout() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: c.surface },
        headerTintColor: c.fg,
        headerTitleStyle: { fontWeight: '700' },
        headerShadowVisible: false,
        // при заданной высоте нижний отступ под жестовую полосу нужно добавить самим
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.line, height: TAB_BAR_HEIGHT + insets.bottom },
        tabBarActiveTintColor: c.fg,
        tabBarInactiveTintColor: c.muted,
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
        sceneStyle: { backgroundColor: c.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: 'Music Master', tabBarLabel: 'Главная', tabBarIcon: ({ color, size }) => <Icon name="home" color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="library"
        options={{ title: 'Упражнения', tabBarLabel: 'Каталог', tabBarIcon: ({ color, size }) => <Icon name="library" color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="tuner"
        options={{ title: 'Тюнер', tabBarIcon: ({ color, size }) => <Icon name="tuner" color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="track"
        options={{ title: 'Трек', tabBarIcon: ({ color, size }) => <Icon name="track" color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="more"
        options={{ title: 'Ещё', tabBarIcon: ({ color, size }) => <Icon name="more" color={color} size={size} /> }}
      />
      {/* Экраны без значка на панели: открываются с главной */}
      <Tabs.Screen name="course" options={{ title: 'Курс барабанов', href: null }} />
      <Tabs.Screen name="plan" options={{ title: 'План на 12 недель', href: null }} />
    </Tabs>
  );
}
