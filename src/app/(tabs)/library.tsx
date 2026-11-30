import { useRouter } from 'expo-router';
import { memo, useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { Icon } from '../../components/Icon';
import { Btn, T } from '../../components/ui';
import { entryAt, filterLibrary, LIB_FIRST, LIB_SIZE, learnedInLibrary, MASK, SECTIONS, type LibEntry } from '../../data/library';
import { useStore } from '../../lib/store';
import { MONO, useTheme } from '../../lib/theme';

const ROW_H = 76;
/** 10000 → «10 000» (без Intl: на телефоне он может быть неполным) */
const fmt = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
const GRID_WORD: Record<number, string> = { 4: 'четверти', 8: 'восьмые', 12: 'триоли', 16: 'шестнадцатые' };

const FEATURES: { label: string; bit: number }[] = [
  { label: 'Бочка', bit: MASK.BD },
  { label: 'Райд', bit: MASK.RD },
  { label: 'Тома', bit: MASK.TM | MASK.FT },
  { label: 'Крэш', bit: MASK.CR },
  { label: 'Тихие ноты', bit: MASK.ghost },
  { label: 'Открытый хай-хэт', bit: MASK.open },
  { label: 'Аппликатура', bit: MASK.st },
];

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={{
        minHeight: 38,
        paddingHorizontal: 12,
        justifyContent: 'center',
        borderRadius: 19,
        borderWidth: 1,
        borderColor: on ? c.ink : c.line,
        backgroundColor: on ? c.ink : c.surface,
      }}
    >
      <Text style={{ color: on ? c.onInk : c.fg, fontSize: 14, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

const Row = memo(function Row({ index, done, onOpen }: { index: number; done: boolean; onOpen: (id: number) => void }) {
  const c = useTheme();
  const e: LibEntry = entryAt(index);
  const dots: { k: 'HH' | 'RD' | 'SD' | 'TM' | 'BD' | 'CR'; on: boolean }[] = [
    { k: 'HH', on: !!(e.mask & MASK.HH) },
    { k: 'RD', on: !!(e.mask & MASK.RD) },
    { k: 'SD', on: !!(e.mask & MASK.SD) },
    { k: 'TM', on: !!(e.mask & (MASK.TM | MASK.FT)) },
    { k: 'BD', on: !!(e.mask & MASK.BD) },
    { k: 'CR', on: !!(e.mask & MASK.CR) },
  ];
  return (
    <Pressable
      onPress={() => onOpen(e.id)}
      accessibilityRole="button"
      accessibilityLabel={`Упражнение ${e.num}. ${e.section.label}. Уровень ${e.level}${done ? '. Выучено' : ''}`}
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
      <Text style={{ width: 52, color: c.muted, fontFamily: MONO, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{`№${e.num}`}</Text>
      <View style={{ flex: 1, gap: 4 }}>
        <Text numberOfLines={1} style={{ color: c.fg, fontSize: 15, fontWeight: '700' }}>
          {e.section.label}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ color: c.muted, fontSize: 12.5 }}>{`Уровень ${e.level} · ${GRID_WORD[e.n]}`}</Text>
          <View style={{ flexDirection: 'row', gap: 4 }}>
            {dots.map((d) => (
              <View key={d.k} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: d.on ? c[d.k] : c.line }} />
            ))}
          </View>
        </View>
      </View>
      {done ? <Icon name="check" color={c.fg} size={20} /> : <Icon name="chevron" color={c.muted} size={22} />}
    </Pressable>
  );
});

export default function LibraryScreen() {
  const c = useTheme();
  const router = useRouter();
  const { learned } = useStore();
  const [query, setQuery] = useState('');
  const [section, setSection] = useState(-1);
  const [level, setLevel] = useState(0);
  const [need, setNeed] = useState(0);
  const [open, setOpen] = useState(false);

  const list = useMemo(() => filterLibrary({ section, level, need, query }), [section, level, need, query]);
  const active = (section >= 0 ? 1 : 0) + (level ? 1 : 0) + FEATURES.filter((f) => (need & f.bit) === f.bit).length;
  const doneCount = learnedInLibrary(learned);

  const openId = useCallback((id: number) => router.push(`/rhythm/${id}`), [router]);
  const random = () => {
    if (!list.length) return;
    openId(LIB_FIRST + list[Math.floor(Math.random() * list.length)]);
  };
  const reset = () => {
    setQuery('');
    setSection(-1);
    setLevel(0);
    setNeed(0);
  };
  const toggleFeature = (bit: number) => setNeed((v) => ((v & bit) === bit ? v & ~bit : v | bit));

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ width: '100%', maxWidth: 720, alignSelf: 'center', flex: 1 }}>
        <FlatList
          data={list}
          keyExtractor={(i) => String(i)}
          renderItem={({ item }) => <Row index={item} done={learned.has(LIB_FIRST + item)} onOpen={openId} />}
          initialNumToRender={12}
          maxToRenderPerBatch={16}
          windowSize={9}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
          ListHeaderComponent={
            <View style={{ gap: 12, paddingTop: 16, paddingBottom: 12 }}>
              <View style={{ gap: 6 }}>
                <T v="eyebrow">Практика</T>
                <T v="h2" accessibilityRole="header">
                  {`${fmt(LIB_SIZE)} упражнений`}
                </T>
                <T v="small" muted>
                  {`Десять разделов, пять уровней сложности внутри каждого. Выучено ${doneCount}. Каждое упражнение играется, показывает число ударов и ноты на стане.`}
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
                label={active ? `Фильтры · включено ${active}` : 'Фильтры'}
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
                      {SECTIONS.map((s, i) => (
                        <Chip key={s.key} label={s.label} on={section === i} onPress={() => setSection(section === i ? -1 : i)} />
                      ))}
                    </View>
                    {section >= 0 && (
                      <T v="small" muted>
                        {SECTIONS[section].about}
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
                  <View style={{ gap: 6 }}>
                    <T v="eyebrow">В ритме есть</T>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      {FEATURES.map((f) => (
                        <Chip key={f.label} label={f.label} on={(need & f.bit) === f.bit} onPress={() => toggleFeature(f.bit)} />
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
      </View>
    </View>
  );
}
