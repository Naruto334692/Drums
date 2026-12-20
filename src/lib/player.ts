import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { Directory, File, Paths } from 'expo-file-system';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import type { Pattern } from '../data/types';
import { renderLoopCached } from './synth';
import { inspectPcmWav } from '../music/wav';
import { createAudioFileCache } from './audioFileCache';
import { waitForPlaybackProgress, waitForPlaybackStart } from '../music/audioPlaybackGate';
import { createAudioModeQueue } from '../music/audioModeQueue';
import { configureAudibleOutput, describeAudioPlaybackFailure, shouldTreatPlaybackStopAsInterruption } from '../music/audioOutput';

type AudioInterruptionMode = 'doNotMix' | 'mixWithOthers';
const requestAudioMode = createAudioModeQueue<AudioInterruptionMode>((mode) =>
  setAudioModeAsync({
    playsInSilentMode: true,
    shouldPlayInBackground: false,
    interruptionMode: mode,
  }),
);

/** Глобальные изменения аудиосессии выполняются по очереди; одинаковые ожидающие запросы объединяются. */
export function ensureAudioMode(mode: AudioInterruptionMode = 'doNotMix'): Promise<void> {
  return requestAudioMode(mode);
}

/**
 * Wait until Expo Audio has finished loading the generated WAV before playback.
 * A timeout prevents a lesson from remaining stuck forever in a preparing state.
 */
export function waitForAudioPlayerReady(player: AudioPlayer, timeoutMs = 10000, signal?: AbortSignal): Promise<void> {
  if (player.isLoaded) return Promise.resolve();
  if (signal?.aborted) return Promise.reject(new Error('Загрузка аудио отменена'));
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let subscription: { remove: () => void } | null = null;
    const onAbort = () => finish(new Error('Загрузка аудио отменена'));
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      subscription?.remove();
      signal?.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve();
    };
    subscription = player.addListener('playbackStatusUpdate', (status) => {
      if (status.error) finish(new Error(status.error));
      else if (status.isLoaded) finish();
    });
    signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => finish(new Error('Истекло время ожидания загрузки аудио урока')), timeoutMs);
    if (signal?.aborted) finish(new Error('Загрузка аудио отменена'));
    else if (player.isLoaded) finish();
  });
}

export interface Stored {
  uri: string;
  dispose: () => void;
}

let seq = 0;

/** Сохраняет WAV так, чтобы плеер мог его открыть: файл в кэше на телефоне, Blob на вебе */
export async function persist(wav: Uint8Array): Promise<Stored> {
  inspectPcmWav(wav);
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([wav as BlobPart], { type: 'audio/wav' }));
    return { uri: url, dispose: () => URL.revokeObjectURL(url) };
  }
  const cacheDirectory = new Directory(Paths.cache, 'MusicMasterAI', 'render-cache');
  cacheDirectory.create({ idempotent: true, intermediates: true });
  const file = new File(cacheDirectory, `mm-loop-${++seq}.wav`);
  file.create({ overwrite: true });
  try {
    // Expo SDK 58: File.write() is asynchronous. Wait until all PCM bytes are on disk.
    await file.write(wav);
    if (!file.exists || file.size !== wav.byteLength) {
      throw new Error(`WAV записан не полностью: ${file.size} из ${wav.byteLength} байт`);
    }
    return {
      uri: file.uri,
      dispose: () => {
        try { file.delete(); } catch { /* файл уже удалён */ }
      },
    };
  } catch (error) {
    try { file.delete(); } catch { /* частичный файл удалён или недоступен */ }
    throw error;
  }
}

/**
 * Cache a few recently rendered lesson files. Active players hold leases so
 * LRU eviction cannot delete the WAV currently used by Expo Audio.
 */
const lessonAudioFileCache = createAudioFileCache<Stored>({
  maxEntries: 3,
  maxBytes: 12 * 1024 * 1024,
  create: persist,
});

export function persistCached(wav: Uint8Array): Promise<Stored> {
  return lessonAudioFileCache.acquire(wav);
}

export interface PatternPlayer {
  playing: boolean;
  /** Номер текущей ноты такта или null, когда ритм не играет */
  step: number | null;
  error: string | null;
  toggle: () => void;
  stop: () => void;
}

export function usePatternPlayer(pattern: Pattern, bpm: number, metronome: boolean): PatternPlayer {
  const [playing, setPlaying] = useState(false);
  const [step, setStep] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stepRef = useRef<number | null>(null);

  const playerRef = useRef<AudioPlayer | null>(null);
  const storedRef = useRef<Stored | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const tokenRef = useRef(0);
  const readinessAbortRef = useRef<AbortController | null>(null);
  const statusSubscriptionRef = useRef<{ remove: () => void } | null>(null);
  const playingRef = useRef(false);
  const latest = useRef({ pattern, bpm, metronome });
  latest.current = { pattern, bpm, metronome };

  const teardown = useCallback(() => {
    readinessAbortRef.current?.abort();
    readinessAbortRef.current = null;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const pl = playerRef.current;
    playerRef.current = null;
    statusSubscriptionRef.current?.remove();
    statusSubscriptionRef.current = null;
    if (pl) {
      try {
        pl.pause();
      } catch {
        /* плеер уже освобождён */
      }
      try {
        pl.release();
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
    setError(null);
    // Пауза в один кадр, чтобы кнопка успела обновиться до тяжёлого расчёта звука
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    if (my !== tokenRef.current) return;

    const cur = latest.current;
    let playbackStage = 'подготовка';
    try {
      playbackStage = 'настройка аудиосессии';
      await ensureAudioMode();
      if (my !== tokenRef.current) return;
      playbackStage = 'генерация ритма';
      const rendered = renderLoopCached(cur.pattern, cur.bpm, cur.metronome);
      playbackStage = 'запись WAV в кэш';
      const stored = await persist(rendered.wav);
      if (my !== tokenRef.current) {
        stored.dispose();
        return;
      }
      storedRef.current = stored;
      playbackStage = 'создание аудиоплеера';
      const player = createAudioPlayer({ uri: stored.uri }, { updateInterval: 200 });
      player.loop = true;
      configureAudibleOutput(player, 1);
      playerRef.current = player;
      let playbackWasActive = false;
      const statusSubscription = player.addListener('playbackStatusUpdate', (status) => {
        if (playerRef.current !== player) return;
        if (status.error) {
          setError(describeAudioPlaybackFailure('активное воспроизведение', new Error(status.error)));
          stop();
          return;
        }
        if (status.playing) {
          playbackWasActive = true;
        } else if (shouldTreatPlaybackStopAsInterruption(status, playbackWasActive) && playingRef.current) {
          // Buffering is temporary; a real pause after playback began means the OS interrupted audio.
          setError('Воспроизведение прервано системой. Нажми «Пуск», чтобы продолжить.');
          stop();
        }
      });
      if (my === tokenRef.current && playerRef.current === player) {
        statusSubscriptionRef.current = statusSubscription;
      } else {
        // A synchronous error event may have stopped this player during listener registration.
        statusSubscription.remove();
      }

      const readinessController = new AbortController();
      readinessAbortRef.current = readinessController;
      playbackStage = 'загрузка WAV в аудиоплеер';
      await waitForAudioPlayerReady(player, 10000, readinessController.signal);
      if (my !== tokenRef.current) return;
      playbackStage = 'запуск аудио';
      player.play();
      playbackStage = 'подтверждение запуска';
      await waitForPlaybackStart(
        () => player.playing,
        (listener) => player.addListener('playbackStatusUpdate', listener),
        5000,
        readinessController.signal,
      );
      playbackStage = 'проверка движения аудиопозиции';
      await waitForPlaybackProgress(
        () => player.currentTime,
        (listener) => player.addListener('playbackStatusUpdate', listener),
        3000,
        0.02,
        readinessController.signal,
      );
      if (readinessAbortRef.current === readinessController) readinessAbortRef.current = null;
      if (my !== tokenRef.current) return;

      playbackStage = 'циклическое воспроизведение';
      const n = cur.pattern.n;
      timerRef.current = setInterval(() => {
        const pos = (player.currentTime % rendered.barSec) / rendered.barSec;
        const nextStep = Math.min(n - 1, Math.floor(pos * n));
        if (stepRef.current !== nextStep) {
          stepRef.current = nextStep;
          setStep(nextStep);
        }
      }, 40);
    } catch (error) {
      if (my === tokenRef.current) {
        setError(describeAudioPlaybackFailure(playbackStage, error));
        stop();
      }
    }
  }, [teardown, stop]);

  const toggle = useCallback(() => {
    if (playingRef.current) stop();
    else void start();
  }, [start, stop]);

  // Stop lesson audio when navigating away, even if the screen remains mounted.
  useFocusEffect(
    useCallback(() => {
      return () => stop();
    }, [stop]),
  );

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

  return { playing, step, error, toggle, stop };
}
