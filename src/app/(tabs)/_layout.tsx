import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../../components/Icon';
import { AppHeader } from '../../components/Teacher';
import { UI_FONT, useTheme } from '../../lib/theme';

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
        tabBarStyle: {
          backgroundColor: c.surface,
          borderTopColor: c.BD,
          borderTopWidth: 1,
          height: TAB_BAR_HEIGHT + insets.bottom,
          paddingTop: 4,
          shadowColor: c.BD,
          shadowOpacity: c.darkMode ? 0.2 : 0.05,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: -3 },
          elevation: 12,
        },
        tabBarItemStyle: { marginHorizontal: 2, borderRadius: 11 },
        tabBarActiveTintColor: c.accent,
        tabBarInactiveTintColor: c.muted,
        tabBarLabelStyle: { fontSize: 10, fontWeight: '800', fontFamily: UI_FONT, letterSpacing: 0.65, textTransform: 'uppercase' },
        sceneStyle: { backgroundColor: c.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Music Master', tabBarLabel: 'Главная', tabBarIcon: ({ color, size, focused }) => (
        <View style={{
          width: 34, height: 29, alignItems: 'center', justifyContent: 'center',
          borderRadius: 9, borderWidth: focused ? 1 : 0,
          borderColor: focused ? c.accent : 'transparent',
          backgroundColor: focused ? c.hl : 'transparent',
          shadowColor: c.BD, shadowOpacity: focused && c.darkMode ? 0.42 : 0,
          shadowRadius: 7, elevation: focused ? 3 : 0,
        }}>
          <Icon name="home" color={color} size={size} />
        </View>
      ) }} />
      <Tabs.Screen name="library" options={{ title: 'Упражнения', tabBarLabel: 'Каталог', tabBarIcon: ({ color, size, focused }) => (
        <View style={{
          width: 34, height: 29, alignItems: 'center', justifyContent: 'center',
          borderRadius: 9, borderWidth: focused ? 1 : 0,
          borderColor: focused ? c.accent : 'transparent',
          backgroundColor: focused ? c.hl : 'transparent',
          shadowColor: c.BD, shadowOpacity: focused && c.darkMode ? 0.42 : 0,
          shadowRadius: 7, elevation: focused ? 3 : 0,
        }}>
          <Icon name="library" color={color} size={size} />
        </View>
      ) }} />
      <Tabs.Screen name="studio" options={{ title: 'Студия', tabBarLabel: 'Студия', tabBarIcon: ({ color, size, focused }) => (
        <View style={{
          width: 34, height: 29, alignItems: 'center', justifyContent: 'center',
          borderRadius: 9, borderWidth: focused ? 1 : 0,
          borderColor: focused ? c.accent : 'transparent',
          backgroundColor: focused ? c.hl : 'transparent',
          shadowColor: c.BD, shadowOpacity: focused && c.darkMode ? 0.42 : 0,
          shadowRadius: 7, elevation: focused ? 3 : 0,
        }}>
          <Icon name="studio" color={color} size={size} />
        </View>
      ) }} />
      <Tabs.Screen name="search" options={{ title: 'Умный поиск', tabBarLabel: 'Поиск', tabBarIcon: ({ color, size, focused }) => (
        <View style={{
          width: 34, height: 29, alignItems: 'center', justifyContent: 'center',
          borderRadius: 9, borderWidth: focused ? 1 : 0,
          borderColor: focused ? c.accent : 'transparent',
          backgroundColor: focused ? c.hl : 'transparent',
          shadowColor: c.BD, shadowOpacity: focused && c.darkMode ? 0.42 : 0,
          shadowRadius: 7, elevation: focused ? 3 : 0,
        }}>
          <Icon name="search" color={color} size={size} />
        </View>
      ) }} />
      <Tabs.Screen name="more" options={{ title: 'Ещё', tabBarLabel: 'Ещё', tabBarIcon: ({ color, size, focused }) => (
        <View style={{
          width: 34, height: 29, alignItems: 'center', justifyContent: 'center',
          borderRadius: 9, borderWidth: focused ? 1 : 0,
          borderColor: focused ? c.accent : 'transparent',
          backgroundColor: focused ? c.hl : 'transparent',
          shadowColor: c.BD, shadowOpacity: focused && c.darkMode ? 0.42 : 0,
          shadowRadius: 7, elevation: focused ? 3 : 0,
        }}>
          <Icon name="more" color={color} size={size} />
        </View>
      ) }} />
    </Tabs>
  );
}
