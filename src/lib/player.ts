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
import { waitForAudioPlayerReady } from '../music/audioPlayerReadiness';
import { LessonStartupPreparationError, prepareLessonStartup } from '../music/lessonStartup';
import { elapsedMilliseconds, monotonicNow, type AudioStartupMetrics } from '../music/audioStartupMetrics';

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

export { waitForAudioPlayerReady };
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
  startupMetrics: AudioStartupMetrics | null;
  toggle: () => void;
  stop: () => void;
}

export function usePatternPlayer(pattern: Pattern, bpm: number, metronome: boolean): PatternPlayer {
  const [playing, setPlaying] = useState(false);
  const [step, setStep] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [startupMetrics, setStartupMetrics] = useState<AudioStartupMetrics | null>(null);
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
    const startupStartedAt = monotonicNow();
    let renderMs = 0;
    let wavPersistMs = 0;
    let audioSessionMs = 0;
    let playerReadyMs = 0;
    let playConfirmationMs = 0;
    let progressConfirmationMs = 0;
    let toPlayingMs = 0;
    let toProgressMs = 0;
    let playingConfirmed = false;
    let progressConfirmed = false;
    setStartupMetrics(null);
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
      const prepared = await prepareLessonStartup(
        async () => {
          if (my !== tokenRef.current) {
            throw new Error('Запуск ритма отменён перед подготовкой WAV.');
          }
          playbackStage = 'генерация ритма';
          const renderStartedAt = monotonicNow();
          const rendered = renderLoopCached(cur.pattern, cur.bpm, cur.metronome);
          renderMs = elapsedMilliseconds(renderStartedAt);
          playbackStage = 'запись WAV в кэш';
          const persistStartedAt = monotonicNow();
          const stored = await persistCached(rendered.wav);
          wavPersistMs = elapsedMilliseconds(persistStartedAt);
          if (my !== tokenRef.current) {
            stored.dispose();
            throw new Error('Запуск ритма отменён после подготовки WAV.');
          }
          return { rendered, stored, dispose: () => stored.dispose() };
        },
        async () => {
          playbackStage = 'настройка аудиосессии';
          const sessionStartedAt = monotonicNow();
          try { await ensureAudioMode(); }
          finally { audioSessionMs = elapsedMilliseconds(sessionStartedAt); }
        },
        { audio: 'подготовка WAV ритма', session: 'настройка аудиосессии' },
      );
      const { rendered, stored } = prepared;
      if (my !== tokenRef.current) {
        prepared.dispose();
        return;
      }
      storedRef.current = stored;
      playbackStage = 'создание аудиоплеера';
      const playerReadyStartedAt = monotonicNow();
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
      playerReadyMs = elapsedMilliseconds(playerReadyStartedAt);
      if (my !== tokenRef.current) return;
      playbackStage = 'запуск аудио';
      const playStartedAt = monotonicNow();
      player.play();
      playbackStage = 'подтверждение запуска';
      await waitForPlaybackStart(
        () => player.playing,
        (listener) => player.addListener('playbackStatusUpdate', listener),
        5000,
        readinessController.signal,
      );
      playingConfirmed = true;
      playConfirmationMs = elapsedMilliseconds(playStartedAt);
      toPlayingMs = elapsedMilliseconds(startupStartedAt);
      playbackStage = 'проверка движения аудиопозиции';
      const progressStartedAt = monotonicNow();
      await waitForPlaybackProgress(
        () => player.currentTime,
        (listener) => player.addListener('playbackStatusUpdate', listener),
        3000,
        0.02,
        readinessController.signal,
      );
      progressConfirmed = true;
      progressConfirmationMs = elapsedMilliseconds(progressStartedAt);
      toProgressMs = elapsedMilliseconds(startupStartedAt);
      if (readinessAbortRef.current === readinessController) readinessAbortRef.current = null;
      if (my !== tokenRef.current || playerRef.current !== player) return;
      setStartupMetrics({
        mode: 'drums',
        renderMs,
        wavPersistMs,
        audioSessionMs,
        playerReadyMs,
        playConfirmationMs,
        progressConfirmationMs,
        toPlayingMs,
        toProgressMs,
        playingConfirmed,
        progressConfirmed,
      });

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
        const failureStage = error instanceof LessonStartupPreparationError ? error.stage : playbackStage;
        setStartupMetrics({
          mode: 'drums',
          renderMs,
          wavPersistMs,
          audioSessionMs,
          playerReadyMs,
          playConfirmationMs,
          progressConfirmationMs,
          toPlayingMs,
          toProgressMs,
          playingConfirmed,
          progressConfirmed,
          failedStage: failureStage,
        });
        setError(describeAudioPlaybackFailure(failureStage, error));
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

  return { playing, step, error, startupMetrics, toggle, stop };
}
