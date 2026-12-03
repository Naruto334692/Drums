import { useRouter } from 'expo-router';
import { memo, useCallback, useMemo, useState, type ReactNode } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { useStore } from '../lib/store';
import { MONO, useTheme } from '../lib/theme';
import type { InstId } from '../music/core';
import { instById, learnedCount, learnId, previewOf, rangeOf, SECTIONS, totalOf } from '../music/catalog';
import { Icon } from './Icon';
import { Btn, Chip, T } from './ui';

const ROW_H = 76;
/** 10000 → «10 000» (без Intl: на телефоне он может быть неполным) */
const fmt = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

const Row = memo(function Row({ inst, n, done, onOpen }: { inst: InstId; n: number; done: boolean; onOpen: (n: number) => void }) {
  const c = useTheme();
  const preview = previewOf(inst, n);
  const sectionLabel = preview?.sectionLabel ?? 'Упражнение';
  const level = preview?.level ?? 1;
  return (
    <Pressable
      onPress={() => onOpen(n)}
      accessibilityRole="button"
      accessibilityLabel={`Упражнение ${n}. ${sectionLabel}. Уровень ${level}${done ? '. Выучено' : ''}`}
      style={({ pressed }) => ({
        height: ROW_H - 8,
        marginBottom: 8,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 14,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: done ? c.fg : c.line,
        backgroundColor: c.surface,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Text style={{ width: 52, color: c.muted, fontFamily: MONO, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{`№${n}`}</Text>
      <View style={{ flex: 1, gap: 4 }}>
        <Text numberOfLines={1} style={{ color: c.fg, fontSize: 15, fontWeight: '700' }}>
          {sectionLabel}
        </Text>
        <Text numberOfLines={1} style={{ color: c.muted, fontSize: 12.5 }}>
          {`Уровень ${level} · нотное упражнение`}
        </Text>
      </View>
      {done ? <Icon name="check" color={c.fg} size={20} /> : <Icon name="chevron" color={c.muted} size={22} />}
    </Pressable>
  );
});

/** Каталог упражнений одного струнного инструмента или синтезатора: 10 000 номеров, разделы, уровни, поиск по номеру */
export function InstrumentCatalog({ inst, header }: { inst: InstId; header: ReactNode }) {
  const c = useTheme();
  const router = useRouter();
  const { learned } = useStore();
  const info = instById(inst)!;
  const secs = SECTIONS[inst];
  const [query, setQuery] = useState('');
  const [section, setSection] = useState(-1);
  const [level, setLevel] = useState(0);
  const [open, setOpen] = useState(false);

  const list = useMemo(() => {
    const out: number[] = [];
    const from = section >= 0 ? section : 0;
    const to = section >= 0 ? section : secs.length - 1;
    for (let s = from; s <= to; s++) {
      const [a, b] = rangeOf(inst, s, level);
      for (let n = a; n <= b; n++) out.push(n);
    }
    return query ? out.filter((n) => String(n).startsWith(query)) : out;
  }, [inst, secs.length, section, level, query]);

  const active = (section >= 0 ? 1 : 0) + (level ? 1 : 0);
  const doneCount = learnedCount(learned, inst);
  const openN = useCallback((n: number) => router.push(`/piece/${inst}/${n}`), [router, inst]);
  const random = () => {
    if (list.length) openN(list[Math.floor(Math.random() * list.length)]);
  };
  const reset = () => {
    setQuery('');
    setSection(-1);
    setLevel(0);
  };

  return (
    <FlatList
      data={list}
      keyExtractor={(n) => String(n)}
      renderItem={({ item }) => <Row inst={inst} n={item} done={learned.has(learnId(inst, item))} onOpen={openN} />}
      initialNumToRender={12}
      maxToRenderPerBatch={16}
      windowSize={9}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
      ListHeaderComponent={
        <View style={{ gap: 12, paddingTop: 16, paddingBottom: 12 }}>
          {header}
          <View style={{ gap: 6 }}>
            <T v="eyebrow">{`${info.name} · практика`}</T>
            <T v="h2" accessibilityRole="header">
              {`${fmt(totalOf(inst))} упражнений`}
            </T>
            <T v="small" muted>
              {`${secs.length} разделов, пять уровней сложности внутри каждого. Выучено ${doneCount}. В каждом упражнении есть ноты${inst === 'sy' ? ' для двух рук' : ' и табулатура'}, звук, подсветка ноты и метроном.`}
            </T>
          </View>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Номер упражнения"
              placeholderTextColor={c.muted}
              keyboardType="number-pad"
              inputMode="numeric"
              maxLength={5}
              accessibilityLabel="Найти по номеру"
              style={{
                flex: 1,
                minWidth: 0,
                minHeight: 48,
                paddingHorizontal: 14,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: c.line,
                backgroundColor: c.surface,
                color: c.fg,
                fontSize: 16,
              }}
            />
            <Btn label="Случайное" onPress={random} disabled={!list.length} style={{ minHeight: 48, flexShrink: 0 }} />
          </View>

          <Btn
            label={active ? `Фильтры · включено ${active}` : 'Разделы и уровни'}
            small
            onPress={() => setOpen((v) => !v)}
            accessibilityLabel={open ? 'Скрыть фильтры' : 'Показать фильтры'}
          />

          {open && (
            <View style={{ gap: 12 }}>
              <View style={{ gap: 6 }}>
                <T v="eyebrow">Раздел</T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  <Chip label="Все" on={section < 0} onPress={() => setSection(-1)} />
                  {secs.map((s, i) => (
                    <Chip key={s.key} label={s.label} on={section === i} onPress={() => setSection(section === i ? -1 : i)} />
                  ))}
                </View>
                {section >= 0 && (
                  <T v="small" muted>
                    {secs[section].about}
                  </T>
                )}
              </View>
              <View style={{ gap: 6 }}>
                <T v="eyebrow">Уровень внутри раздела</T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  <Chip label="Все" on={level === 0} onPress={() => setLevel(0)} />
                  {[1, 2, 3, 4, 5].map((l) => (
                    <Chip key={l} label={String(l)} on={level === l} onPress={() => setLevel(level === l ? 0 : l)} />
                  ))}
                </View>
              </View>
              <Btn label="Сбросить фильтры" small onPress={reset} disabled={!active && !query} />
            </View>
          )}

          <T v="mono" muted accessibilityLiveRegion="polite">{`Найдено: ${fmt(list.length)}`}</T>
        </View>
      }
      ListEmptyComponent={
        <View style={{ gap: 10, paddingVertical: 24 }}>
          <T>Под эти условия упражнений нет. Сбрось фильтры или поменяй номер.</T>
          <Btn label="Сбросить фильтры" onPress={reset} />
        </View>
      }
    />
  );
}
