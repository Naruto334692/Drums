import { useMemo, useRef, useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { Pressable, TextInput, View } from 'react-native';
import { nextSteps } from '../ai/teacher';
import { Icon } from '../components/Icon';
import { useTeacher } from '../components/Teacher';
import { Btn, Card, Screen, T } from '../components/ui';
import {
  filterQuickAccessItems,
  QUICK_ACCESS_SECTIONS,
  type QuickAccessItem,
} from '../navigation/quickAccess';
import { useStore } from '../lib/store';
import { useTheme } from '../lib/theme';

export default function QuickAccessScreen() {
  const c = useTheme();
  const router = useRouter();
  const { open } = useTeacher();
  const { learned } = useStore();
  const [query, setQuery] = useState('');
  const lastNavigation = useRef(0);
  const items = useMemo(() => filterQuickAccessItems(query), [query]);
  const next = nextSteps(learned)[0];

  const openItem = (item: QuickAccessItem) => {
    if (item.action === 'teacher') {
      open();
      return;
    }
    const now = Date.now();
    if (now - lastNavigation.current < 250) return;
    lastNavigation.current = now;

    if (item.instrument) {
      router.replace({
        pathname: '/library',
        params: {inst: item.instrument, t: String(now)},
      });
      return;
    }
    if (item.route) router.replace(item.route as Href);
  };

  return (
    <Screen>
      <View style={{gap: 5}}>
        <T v="eyebrow">Навигация за один шаг</T>
        <T v="h2" accessibilityRole="header">Все разделы рядом</T>
        <T v="small" muted>
          Найди нужный инструмент или действие. Открытие раздела заменяет только экран быстрого доступа — предыдущий экран остаётся в истории.
        </T>
      </View>

      {next?.n ? (
        <Card
          highlight
          onPress={() => router.replace(next.route as Href)}
          accessibilityLabel={`Продолжить обучение: ${next.name}, упражнение ${next.n}`}
          style={{gap: 5}}
        >
          <View style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
            <Icon name="play" color={c.ink} size={18} />
            <T v="eyebrow">Продолжить обучение</T>
          </View>
          <T v="h3">{next.name}</T>
          <T v="small" muted>{`Следующее упражнение № ${next.n}${next.section ? ` · ${next.section}` : ''}`}</T>
        </Card>
      ) : null}

      <View style={{flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: c.ink, backgroundColor: c.surface, paddingHorizontal: 12}}>
        <Icon name="search" color={c.accent} size={20} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Найти раздел или действие"
          placeholderTextColor={c.muted}
          accessibilityLabel="Поиск по быстрому меню"
          returnKeyType="search"
          autoCorrect={false}
          style={{flex: 1, minHeight: 50, color: c.fg, fontSize: 15}}
        />
        {query ? (
          <Pressable
            onPress={() => setQuery('')}
            accessibilityRole="button"
            accessibilityLabel="Очистить поиск"
            hitSlop={8}
          >
            <Icon name="close" color={c.muted} size={18} />
          </Pressable>
        ) : null}
      </View>
      <T v="mono" muted>{`Найдено: ${items.length} из ${filterQuickAccessItems('').length}`}</T>

      {items.length === 0 ? (
        <Card style={{gap: 8}}>
          <T v="h3">Ничего не найдено</T>
          <T v="small" muted>Проверь написание или сократи запрос.</T>
          <Btn small label="Показать все разделы" onPress={() => setQuery('')} style={{alignSelf: 'flex-start'}} />
        </Card>
      ) : null}

      {QUICK_ACCESS_SECTIONS.map((section) => {
        const sectionItems = items.filter((item) => item.section === section);
        if (!sectionItems.length) return null;
        return (
          <View key={section} style={{gap: 9}}>
            <T v="eyebrow">{section}</T>
            <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 9}}>
              {sectionItems.map((item) => (
                <Card
                  key={item.id}
                  onPress={() => openItem(item)}
                  accessibilityLabel={`${item.title}. ${item.description}`}
                  style={{flexBasis: '47%', flexGrow: 1, minHeight: 118, gap: 7, padding: 13}}
                >
                  <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'}}>
                    <Icon name={item.icon} color={c.ink} size={23} />
                    <Icon name="chevron" color={c.muted} size={17} />
                  </View>
                  <T v="h3">{item.title}</T>
                  <T v="small" muted>{item.description}</T>
                </Card>
              ))}
            </View>
          </View>
        );
      })}
    </Screen>
  );
}
