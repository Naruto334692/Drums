import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { Chart } from '../../components/Chart';
import { Icon } from '../../components/Icon';
import { Staff } from '../../components/Staff';
import { Btn, Card, Screen, Stepper, T, Toggle } from '../../components/ui';
import { getModule, patterns } from '../../data/course';
import { isLibraryId, LIB_FIRST, LIB_LAST, libNumber, levelOf, startTempo } from '../../data/library';
import { findPattern } from '../../data/lookup';
import { usePatternPlayer } from '../../lib/player';
import { useStore } from '../../lib/store';
import { useTheme } from '../../lib/theme';
import { formatAudioStartupMetrics } from '../../music/audioStartupMetrics';

export default function RhythmScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const p = findPattern(Number(id));

  if (!p) {
    return (
      <Screen>
        <T>Такого ритма нет.</T>
      </Screen>
    );
  }
  return <RhythmView key={p.id} pattern={p} />;
}

function RhythmView({ pattern: p }: { pattern: NonNullable<ReturnType<typeof findPattern>> }) {
  const c = useTheme();
  const router = useRouter();
  const { tempo, setTempo, metronome, setMetronome, learned, toggleLearned } = useStore();
  const player = usePatternPlayer(p, tempo, metronome);
  const mod = getModule(p.mod);
  const done = learned.has(p.id);
  const lib = isLibraryId(p.id);
  const idx = patterns.findIndex((x) => x.id === p.id);
  // Ритмы курса идут по порядку курса, упражнения библиотеки по номерам библиотеки
  const prevId = lib ? (p.id > LIB_FIRST ? p.id - 1 : undefined) : idx > 0 ? patterns[idx - 1].id : undefined;
  const nextId = lib ? (p.id < LIB_LAST ? p.id + 1 : undefined) : idx < patterns.length - 1 ? patterns[idx + 1].id : undefined;
  const level = lib ? levelOf(p.id) : 0;

  const go = (target: number | undefined) => {
    if (target === undefined) return;
    player.stop();
    router.replace(`/rhythm/${target}`);
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: lib ? `Упражнение №${libNumber(p.id)}` : `Ритм №${p.id}` }} />
      <View style={{ gap: 6 }}>
        <T v="eyebrow">{lib ? `Библиотека · уровень ${level}` : `Модуль ${p.mod}${mod ? ` · ${mod.title}` : ''}`}</T>
        <T v="h2" accessibilityRole="header">
          {p.title}
        </T>
      </View>

      <Card style={{ paddingHorizontal: 10 }}>
        <Chart pattern={p} step={player.step} />
      </Card>

      <Card style={{ paddingHorizontal: 10, gap: 8 }}>
        <View style={{ paddingHorizontal: 4 }}>
          <T v="eyebrow">Ноты на стане</T>
        </View>
        <Staff pattern={p} step={player.step} />
        <Btn label="Как читать ноты" small onPress={() => router.push('/notation')} />
      </Card>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {p.info.map((r) => (
          <View
            key={r.k}
            accessible
            accessibilityLabel={`${r.name}: ${r.total} ударов${r.ghost ? `, ещё ${r.ghost} тихих` : ''}${r.open ? `, из них ${r.open} открытых` : ''}`}
            style={{
              flexDirection: 'row',
              alignItems: 'baseline',
              gap: 6,
              borderWidth: 1,
              borderColor: c.line,
              backgroundColor: c.surface,
              borderRadius: 10,
              paddingHorizontal: 10,
              paddingVertical: 4,
            }}
          >
            <T style={{ color: c[r.k], fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{r.total}</T>
            <T v="small">{r.name}</T>
            {r.ghost > 0 && (
              <T v="small" muted>{`+${r.ghost} тихих`}</T>
            )}
            {r.open > 0 && (
              <T v="small" muted>{`${r.open} открытых`}</T>
            )}
          </View>
        ))}
      </View>

      <Card style={{ gap: 6 }}>
        {p.info.map((r) => (
          <View key={r.k} style={{ flexDirection: 'row', gap: 10 }}>
            <T v="small" muted style={{ width: 96 }}>
              {r.name}
            </T>
            <T v="mono" style={{ flex: 1 }}>
              {r.text}
            </T>
          </View>
        ))}
      </Card>

      {p.tip ? <T>{p.tip}</T> : null}
      <T v="small" muted>{`Всего ударов в такте: ${p.hits}`}</T>

      <Card style={{ gap: 14 }}>
        <Btn
          kind={player.playing ? 'plain' : 'ink'}
          label={player.playing ? 'Стоп' : 'Играть'}
          onPress={player.toggle}
          icon={<Icon name={player.playing ? 'stop' : 'play'} color={player.playing ? c.fg : c.onInk} size={18} />}
        />
        {player.error ? <T v="small" style={{ color: c.danger }}>{player.error}</T> : null}
        {player.startupMetrics ? <T v="small" muted>{formatAudioStartupMetrics(player.startupMetrics)}</T> : null}
        <Stepper value={tempo} onChange={setTempo} />
        {lib && (
          <Btn
            small
            label={`Темп для этого уровня: ${startTempo(p.n, level)} BPM`}
            onPress={() => setTempo(startTempo(p.n, level))}
            disabled={tempo === startTempo(p.n, level)}
          />
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <T style={{ fontWeight: '600' }}>Метроном</T>
          <Toggle
            value={metronome}
            onValueChange={setMetronome}
            accessibilityLabel="Метроном"
          />
        </View>
      </Card>

      <Btn
        kind={done ? 'ink' : 'plain'}
        label={done ? 'Выучен' : 'Отметить как выученный'}
        onPress={() => toggleLearned(p.id)}
        icon={done ? <Icon name="check" color={c.onInk} size={18} /> : undefined}
      />

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Btn
          label="Назад"
          disabled={prevId === undefined}
          onPress={() => go(prevId)}
          style={{ flex: 1 }}
          accessibilityLabel={prevId !== undefined ? `Предыдущий ритм, номер ${lib ? libNumber(prevId) : prevId}` : 'Предыдущего ритма нет'}
        />
        <Btn
          label="Дальше"
          disabled={nextId === undefined}
          onPress={() => go(nextId)}
          style={{ flex: 1 }}
          accessibilityLabel={nextId !== undefined ? `Следующий ритм, номер ${lib ? libNumber(nextId) : nextId}` : 'Следующего ритма нет'}
        />
      </View>
    </Screen>
  );
}
