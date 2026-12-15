import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../../components/Icon';
import { Btn, Card, Chip, T } from '../../components/ui';
import { llmErrorText, understandQuery, type IntentPatch } from '../../ai/llm';
import { mergeIntent, parseQuery, runSearch, type Hit } from '../../ai/search';
import { useStore } from '../../lib/store';
import { MONO, useTheme } from '../../lib/theme';

const EXAMPLES = [
  'лёгкий рифф в ми миноре для электрогитары',
  'вальс для синтезатора до мажор',
  'бас 808',
  'звук хлопка',
  'бесплатный компрессор',
  'как записать голос',
  'барабаны 120 bpm для начинающих',
  'ноты для гитары',
];

const PAGE = 6;

function Group({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <View style={{ gap: 8 }}>
      <T v="eyebrow">{title}</T>
      {children}
      {note ? (
        <T v="small" muted>
          {note}
        </T>
      ) : null}
    </View>
  );
}

function HitCard({ h, onPress, hint }: { h: Hit; onPress?: () => void; hint?: string }) {
  const c = useTheme();
  return (
    <Card onPress={onPress} accessibilityLabel={h.title}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1, gap: 3 }}>
          <T v="h3">{h.title}</T>
          <T v="small" muted>
            {h.sub}
          </T>
          {hint ? (
            <T v="mono" style={{ color: c.accent }}>
              {hint}
            </T>
          ) : null}
        </View>
        {h.badge ? (
          <View style={{ borderWidth: 1, borderColor: c.ink, paddingHorizontal: 6, paddingVertical: 2 }}>
            <Text style={{ color: c.ink, fontFamily: MONO, fontSize: 11, fontWeight: '700' }}>{h.badge}</Text>
          </View>
        ) : null}
        {onPress ? <Icon name="chevron" color={c.muted} size={20} /> : null}
      </View>
    </Card>
  );
}

async function openUrl(url: string) {
  try {
    await Linking.openURL(url);
  } catch {
    /* нет приложения для ссылки */
  }
}

export default function SearchScreen() {
  const c = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ q?: string }>();
  const { neural, apiKey, model } = useStore();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [skip, setSkip] = useState(0);
  const [patch, setPatch] = useState<IntentPatch | null>(null);
  const [ai, setAi] = useState<{ state: 'idle' | 'busy' | 'ok' | 'fail'; note?: string }>({ state: 'idle' });
  const seq = useRef(0);

  const submit = useCallback(
    (raw: string) => {
      const q = raw.trim();
      setQuery(q);
      setSkip(0);
      setPatch(null);
      setAi({ state: 'idle' });
      const my = ++seq.current;
      if (!q || !neural || !apiKey) return;
      setAi({ state: 'busy' });
      understandQuery({ key: apiKey, model }, q)
        .then((p) => {
          if (my !== seq.current) return;
          setPatch(p);
          setAi({ state: p ? 'ok' : 'fail', note: p ? undefined : 'Нейросеть ничего не добавила к разбору.' });
        })
        .catch((e) => {
          if (my === seq.current) setAi({ state: 'fail', note: llmErrorText(e) });
        });
    },
    [neural, apiKey, model],
  );

  // Переход из окна учителя или инструкции: запрос приходит в адресе
  useEffect(() => {
    if (params.q) {
      setText(params.q);
      submit(params.q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.q]);

  const base = useMemo(() => (query ? parseQuery(query) : null), [query]);
  const intent = useMemo(() => (base ? (patch ? mergeIntent(base, patch) : base) : null), [base, patch]);
  const result = useMemo(() => (intent ? runSearch(intent, { limit: PAGE, skip }) : null), [intent, skip]);
  const total = result ? result.sections.length + result.pieces.length + result.studio.length + result.plugins.length + result.help.length : 0;
  const go = (h: Hit) => () => (h.url ? void openUrl(h.url) : h.route ? router.push(h.route) : undefined);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ padding: 16, paddingBottom: 32 + insets.bottom }}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
    >
      <View style={{ width: '100%', maxWidth: 720, alignSelf: 'center', gap: 14 }}>
        <View style={{ gap: 6 }}>
          <T v="eyebrow">Умный поиск</T>
          <T v="small" muted>
            Напиши обычными словами, что нужно: упражнение, ноты, звук, плагин или трек. Поиск понимает инструмент, уровень, тональность, размер и темп.
          </T>
        </View>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: c.ink, backgroundColor: c.surface, paddingHorizontal: 12 }}>
            <Icon name="search" color={c.accent} size={20} />
            <TextInput
              value={text}
              onChangeText={setText}
              onSubmitEditing={() => submit(text)}
              placeholder="Например: бас 808"
              placeholderTextColor={c.muted}
              returnKeyType="search"
              autoCorrect={false}
              accessibilityLabel="Поисковый запрос"
              style={{ flex: 1, minHeight: 48, color: c.fg, fontSize: 16 }}
            />
          </View>
          <Btn kind="ink" label="Найти" onPress={() => submit(text)} />
        </View>

        {!query ? (
          <Group title="Попробуй">
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {EXAMPLES.map((e) => (
                <Chip
                  key={e}
                  label={e}
                  on={false}
                  onPress={() => {
                    setText(e);
                    submit(e);
                  }}
                />
              ))}
            </View>
          </Group>
        ) : null}

        {intent ? (
          <View style={{ gap: 6 }}>
            <T v="mono" muted>
              {intent.understood.length ? 'ПОНЯЛ:' : 'ИЩУ ПО СЛОВАМ'}
            </T>
            {intent.understood.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {intent.understood.map((u) => (
                  <View key={u} style={{ borderWidth: 1, borderColor: c.ink, paddingHorizontal: 8, paddingVertical: 4 }}>
                    <Text style={{ color: c.ink, fontFamily: MONO, fontSize: 12, fontWeight: '700' }}>{u}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            <T v="small" muted>
              {ai.state === 'busy'
                ? 'Нейросеть уточняет запрос…'
                : ai.state === 'ok'
                  ? 'Запрос уточнён нейросетью.'
                  : ai.state === 'fail'
                    ? `${ai.note ?? ''} Показан поиск по правилам.`
                    : 'Поиск по правилам работает без интернета и без нейросети.'}
            </T>
          </View>
        ) : null}

        {result && total === 0 ? (
          <Card style={{ gap: 6 }}>
            <T v="h3">В приложении ничего не нашлось</T>
            <T v="small" muted>
              Попробуй другие слова или посмотри ссылки ниже: там ноты, треки и звуки из интернета.
            </T>
          </Card>
        ) : null}

        {result?.sections.length ? (
          <Group title="Разделы каталога">
            {result.sections.map((h) => (
              <HitCard key={h.id} h={h} onPress={go(h)} />
            ))}
          </Group>
        ) : null}

        {result?.pieces.length ? (
          <Group title="Подходящие упражнения">
            {result.pieces.map((h) => (
              <HitCard key={h.id} h={h} onPress={go(h)} />
            ))}
            <Btn small label="Показать ещё" onPress={() => setSkip((s) => s + PAGE)} />
          </Group>
        ) : result && skip > 0 ? (
          <Btn small label="Больше упражнений нет, вернуться к началу" onPress={() => setSkip(0)} />
        ) : null}

        {result?.studio.length ? (
          <Group title="Звуки и ритмы в Студии" note="Эти звуки приложение создаёт само, готовых файлов в нём нет. Добавь их на дорожку в Студии.">
            {result.studio.map((h) => (
              <HitCard key={h.id} h={h} onPress={go(h)} hint="Открыть Студию" />
            ))}
          </Group>
        ) : null}

        {result?.plugins.length ? (
          <Group title="Плагины и программы" note="Список составлен вручную. Условия и цены меняются, проверяй их на странице производителя. Плагины ставятся в программу для записи на компьютере, а не в телефон.">
            {result.plugins.map((h) => (
              <HitCard key={h.id} h={h} onPress={go(h)} hint="Открыть страницу в браузере" />
            ))}
          </Group>
        ) : null}

        {result?.help.length ? (
          <Group title="Советы и функции">
            {result.help.map((h) => (
              <HitCard key={h.id} h={h} onPress={h.route ? go(h) : undefined} />
            ))}
          </Group>
        ) : null}

        {result?.web.length ? (
          <Group
            title="Искать в интернете"
            note="Откроется сайт в браузере. Ноты, музыка и звуки принадлежат авторам: перед использованием проверь лицензию. Приложение само ничего оттуда не скачивает.">
            {result.web.map((w) => (
              <Pressable
                key={w.id}
                onPress={() => void openUrl(w.url)}
                accessibilityRole="link"
                accessibilityLabel={w.title}
                style={({ pressed }) => ({ borderWidth: 1, borderColor: c.line, padding: 12, gap: 2, opacity: pressed ? 0.7 : 1 })}
              >
                <T v="mono" style={{ color: c.accent, fontWeight: '700' }}>
                  {w.title}
                </T>
                <T v="small" muted>
                  {w.note}
                </T>
              </Pressable>
            ))}
          </Group>
        ) : null}
      </View>
    </ScrollView>
  );
}
