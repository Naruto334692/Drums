import { Tabs } from 'expo-router';
import { View, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../components/Icon';
import { AppHeader } from '../../components/Teacher';
import { SANS, useTheme } from '../../lib/theme';

const TAB_BAR_HEIGHT = 68;

function TabGlyph({ name, color, size, focused }: {
  name: IconName;
  color: ColorValue;
  size: number;
  focused: boolean;
}) {
  const c = useTheme();
  return (
    <View
      style={{
        width: 38,
        height: 32,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 12,
        backgroundColor: focused ? c.accent : 'transparent',
      }}
    >
      <Icon name={name} color={focused ? c.onInk : color} size={size} />
    </View>
  );
}

export default function TabsLayout() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const icon = (name: IconName) => ({ color, size, focused }: { color: ColorValue; size: number; focused: boolean }) => (
    <TabGlyph name={name} color={color} size={size} focused={focused} />
  );

  return (
    <Tabs
      backBehavior="history"
      screenOptions={{
        lazy: true,
        freezeOnBlur: true,
        tabBarHideOnKeyboard: true,
        header: (p) => <AppHeader {...p} />,
        tabBarStyle: {
          backgroundColor: c.surface,
          borderTopColor: c.line,
          borderTopWidth: 1,
          height: TAB_BAR_HEIGHT + insets.bottom,
          paddingTop: 4,
          paddingBottom: Math.max(insets.bottom, 4),
        },
        tabBarActiveTintColor: c.accent,
        tabBarInactiveTintColor: c.muted,
        tabBarLabelStyle: {
          fontFamily: SANS,
          fontSize: 11.5,
          lineHeight: 15,
          fontWeight: '700',
          letterSpacing: 0.1,
          marginTop: 1,
          includeFontPadding: false,
        },
        tabBarIconStyle: { marginTop: 2 },
        tabBarItemStyle: { paddingTop: 1 },
        sceneStyle: { backgroundColor: c.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Music Master', tabBarLabel: 'Главная', tabBarIcon: icon('home') }} />
      <Tabs.Screen name="library" options={{ title: 'Упражнения', tabBarLabel: 'Каталог', tabBarIcon: icon('library') }} />
      <Tabs.Screen name="studio" options={{ title: 'Студия', tabBarLabel: 'Студия', tabBarIcon: icon('studio') }} />
      <Tabs.Screen name="search" options={{ title: 'Умный поиск', tabBarLabel: 'Поиск', tabBarIcon: icon('search') }} />
      <Tabs.Screen name="more" options={{ title: 'Ещё', tabBarLabel: 'Ещё', tabBarIcon: icon('more') }} />
    </Tabs>
  );
}
