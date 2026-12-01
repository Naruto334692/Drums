import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Switch, View } from 'react-native';
import { Icon } from '../../../components/Icon';
import { ChordBoxes, ScoreView } from '../../../components/ScoreView';
import { Btn, Card, Chip, Screen, Stepper, T } from '../../../components/ui';
import { usePiecePlayer } from '../../../lib/piecePlayer';
import { clampTempo, useStore } from '../../../lib/store';
import { useTheme } from '../../../lib/theme';
import { TIMBRES, type Timbre } from '../../../music/audio';
import { getPiece, instById, learnId, SECTIONS, totalOf, type Piece } from '../../../music/catalog';
import type { InstId } from '../../../music/core';

export default function PieceScreen() {
  const { inst, n } = useLocalSearchParams<{ inst: string; n: string }>();
  const info = instById(String(inst));
  const num = Number(n);
  const piece = info && Number.isInteger(num) ? getPiece(info.id, num) : undefined;
  if (!info || !piece) {
    return (
      <Screen>
        <T>Такого упражнения нет.</T>
      </Screen>
    );
  }
  return <PieceView key={`${info.id}${num}`} inst={info.id} piece={piece} />;
}

function PieceView({ inst, piece }: { inst: InstId; piece: Piece }) {
  const c = useTheme();
  const router = useRouter();
  const { metronome, setMetronome, learned, toggleLearned } = useStore();
  const info = instById(inst)!;
  const n = piece.meta.n;
  const total = totalOf(inst);
  const sec = SECTIONS[inst][piece.meta.section];
  const [bpm, setBpm] = useState(piece.bpm);
  const [timbre, setTimbre] = useState<Timbre>('piano');
  const player = usePiecePlayer(`${inst}${n}`, piece.score, bpm, metronome, timbre);
  const lid = learnId(inst, n);
  const done = learned.has(lid);
  const chords = useMemo(() => piece.score.shapes, [piece]);

  const go = (target: number) => {
    if (target < 1 || target > total) return;
    player.stop();
    router.replace(`/piece/${inst}/${target}`);
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: `${info.short} №${n}` }} />
      <View style={{ gap: 6 }}>
        <T v="eyebrow">{`${info.name} · ${sec.label} · уровень ${piece.meta.level}`}</T>
        <T v="h2" accessibilityRole="header">
          {piece.sub}
        </T>
      </View>

      <Card style={{ paddingHorizontal: 6, paddingVertical: 10, gap: 8 }}>
        <ScoreView score={piece.score} active={player.active} />
        <ChordBoxes shapes={chords} />
      </Card>

      <Btn label="Как читать ноты и табулатуру" small onPress={() => router.push('/reading')} />

      <T>{piece.tip}</T>

      <Card style={{ gap: 14 }}>
        <Btn
          kind={player.playing ? 'plain' : 'ink'}
          label={player.preparing ? 'Готовлю звук…' : player.playing ? 'Стоп' : 'Играть'}
          onPress={player.toggle}
          icon={<Icon name={player.playing ? 'stop' : 'play'} color={player.playing ? c.fg : c.onInk} size={18} />}
        />
        <Stepper value={bpm} onChange={(v) => setBpm(clampTempo(v))} />
        <Btn small label={`Рекомендуемый темп: ${piece.bpm} BPM`} onPress={() => setBpm(piece.bpm)} disabled={bpm === piece.bpm} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <T style={{ fontWeight: '600' }}>Метроном</T>
          <Switch
            value={metronome}
            onValueChange={setMetronome}
            accessibilityLabel="Метроном"
            trackColor={{ false: c.line, true: c.ink }}
            thumbColor={c.surface}
          />
        </View>
        {inst === 'sy' && (
          <View style={{ gap: 6 }}>
            <T v="eyebrow">Звук синтезатора</T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {TIMBRES.map((t) => (
                <Chip key={t.id} label={t.name} on={timbre === t.id} onPress={() => setTimbre(t.id)} />
              ))}
            </View>
          </View>
        )}
        <T v="small" muted>
          Упражнение повторяется по кругу. Нота, которая звучит сейчас, подсвечена на стане.
        </T>
      </Card>

      <Btn
        kind={done ? 'ink' : 'plain'}
        label={done ? 'Выучено' : 'Отметить как выученное'}
        onPress={() => toggleLearned(lid)}
        icon={done ? <Icon name="check" color={c.onInk} size={18} /> : undefined}
      />

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Btn label="Назад" disabled={n <= 1} onPress={() => go(n - 1)} style={{ flex: 1 }} accessibilityLabel={n > 1 ? `Предыдущее упражнение, номер ${n - 1}` : 'Предыдущего упражнения нет'} />
        <Btn label="Дальше" disabled={n >= total} onPress={() => go(n + 1)} style={{ flex: 1 }} accessibilityLabel={n < total ? `Следующее упражнение, номер ${n + 1}` : 'Следующего упражнения нет'} />
      </View>
    </Screen>
  );
}
