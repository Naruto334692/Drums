import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Icon } from '../../../components/Icon';
import { ChordBoxes, ScoreView } from '../../../components/ScoreView';
import { Btn, Card, Chip, Screen, Stepper, T, Toggle } from '../../../components/ui';
import { loadLessonSettings, saveLessonSettings } from '../../../lib/lessonSettings';
import { usePiecePlayer } from '../../../lib/piecePlayer';
import { clampTempo, useStore } from '../../../lib/store';
import { useTheme } from '../../../lib/theme';
import { TIMBRES, type Timbre } from '../../../music/audio';
import { LESSON_SPEEDS, LESSON_VOLUMES } from '../../../music/playback';
import { formatAudioStartupMetrics } from '../../../music/audioStartupMetrics';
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
  const [volume, setVolume] = useState(0.8);
  const [speed, setSpeed] = useState(1);
  const [settingsReady, setSettingsReady] = useState(false);
  const [loopStartIndex, setLoopStartIndex] = useState<number | null>(null);
  const [loopEndIndex, setLoopEndIndex] = useState<number | null>(null);

  useEffect(() => {
    let mounted = true;
    void loadLessonSettings().then((settings) => {
      if (!mounted) return;
      setVolume(settings.volume);
      setSpeed(settings.speed);
      setSettingsReady(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!settingsReady) return;
    void saveLessonSettings({ volume, speed });
  }, [settingsReady, volume, speed]);

  const player = usePiecePlayer(`${inst}${n}`, piece.score, bpm, metronome, timbre, volume, speed, loopStartIndex, loopEndIndex);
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
        {player.error ? <T v="small" style={{ color: c.danger }}>{player.error}</T> : null}
        {player.startupMetrics ? <T v="small" muted>{formatAudioStartupMetrics(player.startupMetrics)}</T> : null}
        <View style={{ gap: 8 }}>
          <T v="eyebrow">Повтор фрагмента A–B</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <Btn
              small
              kind={loopStartIndex !== null ? 'ink' : 'plain'}
              label={loopStartIndex === null ? 'Установить A' : `A · позиция ${loopStartIndex + 1}`}
              disabled={player.active === null}
              onPress={() => {
                if (player.active === null) return;
                setLoopStartIndex(player.active);
                setLoopEndIndex(null);
              }}
            />
            <Btn
              small
              kind={loopEndIndex !== null ? 'ink' : 'plain'}
              label={loopEndIndex === null ? 'Установить B' : `B · позиция ${loopEndIndex + 1}`}
              disabled={player.active === null || loopStartIndex === null || player.active < loopStartIndex}
              onPress={() => {
                if (player.active === null || loopStartIndex === null || player.active < loopStartIndex) return;
                setLoopEndIndex(player.active);
              }}
            />
            <Btn
              small
              kind="plain"
              label="Сбросить"
              disabled={loopStartIndex === null && loopEndIndex === null}
              onPress={() => {
                setLoopStartIndex(null);
                setLoopEndIndex(null);
              }}
            />
          </View>
          {loopStartIndex !== null && loopEndIndex !== null ? (
            <T v="small" muted>Повтор включён: позиции {loopStartIndex + 1}–{loopEndIndex + 1}. Для выбора A и B нажимай кнопки во время воспроизведения.</T>
          ) : (
            <T v="small" muted>Во время воспроизведения отметь текущую позицию кнопкой A, затем более позднюю позицию кнопкой B.</T>
          )}
        </View>
        <Stepper value={bpm} onChange={(v) => setBpm(clampTempo(v))} />
        <Btn small label={`Рекомендуемый темп: ${piece.bpm} BPM`} onPress={() => setBpm(piece.bpm)} disabled={bpm === piece.bpm} />
        <View style={{ gap: 7 }}>
          <T v="eyebrow">Скорость воспроизведения</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {settingsReady ? LESSON_SPEEDS.map((rate) => (
              <Chip key={rate} label={`${rate}×`} on={speed === rate} onPress={() => setSpeed(rate)} />
            )) : <T v="small" muted>Загрузка сохранённых настроек…</T>}
          </View>
          <T v="small" muted>Тембр нот корректируется при изменении скорости. Для точного изменения темпа упражнения используй BPM выше.</T>
        </View>
        <View style={{ gap: 7 }}>
          <T v="eyebrow">Громкость урока</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {settingsReady ? LESSON_VOLUMES.map((level) => (
              <Chip key={level} label={`${Math.round(level * 100)}%`} on={volume === level} onPress={() => setVolume(level)} />
            )) : <T v="small" muted>Загрузка сохранённых настроек…</T>}
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <T style={{ fontWeight: '600' }}>Метроном</T>
          <Toggle
            value={metronome}
            onValueChange={setMetronome}
            accessibilityLabel="Метроном"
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
