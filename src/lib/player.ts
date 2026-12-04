import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { Directory, File, Paths } from 'expo-file-system';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import type { Pattern } from '../data/types';
import { renderLoopCached } from './synth';

let audioModeSet = false;

/** Звук должен идти и при выключенном беззвучном режиме iPhone, иначе метроном «молчит» */
export async function ensureAudioMode(): Promise<void> {
  if (audioModeSet) return;
  audioModeSet = true;
  try {
    await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false });
  } catch {
    /* продолжаем с настройками по умолчанию */
  }
}

export interface Stored {
  uri: string;
  dispose: () => void;
}

let seq = 0;

/** Сохраняет WAV так, чтобы плеер мог его открыть: файл в кэше на телефоне, Blob на вебе */
export function persist(wav: Uint8Array): Stored {
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([wav as BlobPart], { type: 'audio/wav' }));
    return { uri: url, dispose: () => URL.revokeObjectURL(url) };
  }
  const cacheDirectory = new Directory(Paths.cache, 'MusicMasterAI', 'render-cache');
  cacheDirectory.create({ idempotent: true, intermediates: true });
  const file = new File(cacheDirectory, `mm-loop-${++seq}.wav`);
  file.create({ overwrite: true });
  file.write(wav);
  return {
    uri: file.uri,
    dispose: () => {
      try {
        file.delete();
      } catch {
        /* файл уже удалён */
      }
    },
  };
}

export interface PatternPlayer {
  playing: boolean;
  /** Номер текущей ноты такта или null, когда ритм не играет */
  step: number | null;
  toggle: () => void;
  stop: () => void;
}

export function usePatternPlayer(pattern: Pattern, bpm: number, metronome: boolean): PatternPlayer {
  const [playing, setPlaying] = useState(false);
  const [step, setStep] = useState<number | null>(null);
  const stepRef = useRef<number | null>(null);

  const playerRef = useRef<AudioPlayer | null>(null);
  const storedRef = useRef<Stored | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const tokenRef = useRef(0);
  const playingRef = useRef(false);
  const latest = useRef({ pattern, bpm, metronome });
  latest.current = { pattern, bpm, metronome };

  const teardown = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const pl = playerRef.current;
    playerRef.current = null;
    if (pl) {
      try {
        pl.pause();
      } catch {
        /* плеер уже освобождён */
      }
      try {
        pl.remove();
      } catch {
        /* плеер уже освобождён */
      }
    }
    const st = storedRef.current;
    storedRef.current = null;
    st?.dispose();
  }, []);

  const stop = useCallback(() => {
    tokenRef.current++;
    playingRef.current = false;
    teardown();
    setPlaying(false);
    stepRef.current = null;
    setStep(null);
  }, [teardown]);

  const start = useCallback(async () => {
    const my = ++tokenRef.current;
    playingRef.current = true;
    teardown();
    setPlaying(true);
    await ensureAudioMode();
    // Пауза в один кадр, чтобы кнопка успела обновиться до тяжёлого расчёта звука
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    if (my !== tokenRef.current) return;

    const cur = latest.current;
    try {
      const rendered = renderLoopCached(cur.pattern, cur.bpm, cur.metronome);
      const stored = persist(rendered.wav);
      if (my !== tokenRef.current) {
        stored.dispose();
        return;
      }
      storedRef.current = stored;
      const player = createAudioPlayer({ uri: stored.uri });
      player.loop = true;
      playerRef.current = player;
      player.play();

      const n = cur.pattern.n;
      timerRef.current = setInterval(() => {
        const pos = (player.currentTime % rendered.barSec) / rendered.barSec;
        const nextStep = Math.min(n - 1, Math.floor(pos * n));
        if (stepRef.current !== nextStep) {
          stepRef.current = nextStep;
          setStep(nextStep);
        }
      }, 40);
    } catch {
      if (my === tokenRef.current) stop();
    }
  }, [teardown, stop]);

  const toggle = useCallback(() => {
    if (playingRef.current) stop();
    else void start();
  }, [start, stop]);

  // Другой ритм: остановить предыдущий
  useEffect(() => {
    stop();
  }, [pattern.id, stop]);

  // Изменили темп или метроном во время игры: пересобрать звук с новыми настройками
  useEffect(() => {
    if (!playingRef.current) return undefined;
    const id = setTimeout(() => {
      if (playingRef.current) void start();
    }, 300);
    return () => clearTimeout(id);
  }, [bpm, metronome, start]);

  // Уход в фон или закрытие экрана
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') stop();
    });
    return () => {
      sub.remove();
      tokenRef.current++;
      playingRef.current = false;
      teardown();
    };
  }, [stop, teardown]);

  return { playing, step, toggle, stop };
}
