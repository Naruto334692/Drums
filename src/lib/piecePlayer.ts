/**
 * Проигрыватель упражнения для струнных и синтезатора. Звук с метрономом считается в один зацикленный WAV
 * (music/audio.ts); подсветка ноты берётся из позиции воспроизведения, а не из таймера, поэтому не уезжает от звука.
 */
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { onsetIndexAt, renderPieceCached, type Rendered, type Timbre } from '../music/audio';
import type { Score } from '../music/core';
import { configureLessonPlaybackRate, getLessonLoopRange } from '../music/playback';
import { configureAudibleOutput, describeAudioPlaybackFailure, shouldTreatPlaybackStopAsInterruption } from '../music/audioOutput';
import { ensureAudioMode, persist, persistCached, waitForAudioPlayerReady, type Stored } from './player';
import { downmixPcmWavToMono, inspectPcmWav } from '../music/wav';
import { canRetryInstrumentMonoPlayback, runWithInstrumentMonoFallback } from '../music/instrumentAudioFallback';
import { waitForPlaybackProgress, waitForPlaybackStart } from '../music/audioPlaybackGate';
import { schedulePieceAudioWarmup } from '../music/audioPrewarm';
import { LessonStartupPreparationError, prepareLessonStartup } from '../music/lessonStartup';
import { elapsedMilliseconds, monotonicNow, type AudioStartupMetrics } from '../music/audioStartupMetrics';

export interface PiecePlayer {
  playing: boolean;
  /** Звук ещё считается (кнопка уже нажата) */
  preparing: boolean;
  /** Номер звучащей ноты или null, когда не играет */
  active: number | null;
  error: string | null;
  startupMetrics: AudioStartupMetrics | null;
  toggle: () => void;
  stop: () => void;
}

export function usePiecePlayer(id: string, score: Score, bpm: number, metronome: boolean, timbre: Timbre, volume = 0.8, speed = 1, loopStartIndex: number | null = null, loopEndIndex: number | null = null): PiecePlayer {
  const [playing, setPlaying] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [startupMetrics, setStartupMetrics] = useState<AudioStartupMetrics | null>(null);
  const activeRef = useRef<number | null>(null);

  const playerRef = useRef<AudioPlayer | null>(null);
  const storedRef = useRef<Stored | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const tokenRef = useRef(0);
  const readinessAbortRef = useRef<AbortController | null>(null);
  const statusSubscriptionRef = useRef<{ remove: () => void } | null>(null);
  const warmupCancelRef = useRef<(() => void) | null>(null);
  const playingRef = useRef(false);
  const seekingRef = useRef(false);
  const previousPositionRef = useRef<number | null>(null);
  const latest = useRef({ score, bpm, metronome, timbre, volume, speed, loopStartIndex, loopEndIndex });
  latest.current = { score, bpm, metronome, timbre, volume, speed, loopStartIndex, loopEndIndex };

  const teardown = useCallback(() => {
    warmupCancelRef.current?.();
    warmupCancelRef.current = null;
    readinessAbortRef.current?.abort();
    readinessAbortRef.current = null;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    seekingRef.current = false;
    previousPositionRef.current = null;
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
    setPreparing(false);
    activeRef.current = null;
    setActive(null);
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
    let startupMode: AudioStartupMetrics['mode'] = 'stereo';
    setStartupMetrics(null);
    const my = ++tokenRef.current;
    playingRef.current = true;
    teardown();
    setPlaying(true);
    setPreparing(true);
    setError(null);
    // Короткая уступка JS event loop позволяет обновить индикатор без фиксированной 30 мс задержки
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    if (my !== tokenRef.current) return;

    const cur = latest.current;
    let playbackStage = 'подготовка';
    try {
      const prepared = await prepareLessonStartup(
        async () => {
          if (my !== tokenRef.current) {
            throw new Error('Запуск урока отменён перед подготовкой WAV.');
          }
          playbackStage = 'генерация мелодии';
          const renderStartedAt = monotonicNow();
          const rendered: Rendered = renderPieceCached(cur.score, cur.bpm, cur.metronome, cur.timbre);
          renderMs = elapsedMilliseconds(renderStartedAt);
          playbackStage = 'запись WAV в кэш';
          const persistStartedAt = monotonicNow();
          const stored = await persistCached(rendered.wav);
          wavPersistMs = elapsedMilliseconds(persistStartedAt);
          if (my !== tokenRef.current) {
            stored.dispose();
            throw new Error('Запуск урока отменён после подготовки WAV.');
          }
          return { rendered, stored, dispose: () => stored.dispose() };
        },
        async () => {
          playbackStage = 'настройка аудиосессии';
          const sessionStartedAt = monotonicNow();
          try { await ensureAudioMode(); }
          finally { audioSessionMs = elapsedMilliseconds(sessionStartedAt); }
        },
        { audio: 'подготовка WAV урока', session: 'настройка аудиосессии' },
      );
      const { rendered, stored } = prepared;
      if (my !== tokenRef.current) {
        prepared.dispose();
        return;
      }
      storedRef.current = stored;
      const readinessController = new AbortController();
      readinessAbortRef.current = readinessController;
      const initialRange = getLessonLoopRange(
        rendered.onsets,
        cur.loopStartIndex,
        cur.loopEndIndex,
        rendered.loopSec,
      );
      let player: AudioPlayer;
      const createInstrumentPlayer = (fallback: boolean): AudioPlayer => {
        playbackStage = fallback ? 'создание резервного моно аудиоплеера' : 'создание стерео аудиоплеера';
        // Create the native player without a source. Attach the status listener
        // first, then replace() the source so a native source-resolution error
        // cannot be mistaken for a failure to construct the player itself.
        const created = createAudioPlayer(null, { updateInterval: 200 });
        playerRef.current = created;
        playbackStage = 'настройка аудиоплеера';
        created.loop = true;
        configureAudibleOutput(created, cur.volume);
        return created;
      };
      const releasePlayerForRetry = () => {
        statusSubscriptionRef.current?.remove();
        statusSubscriptionRef.current = null;
        const previousPlayer = playerRef.current;
        playerRef.current = null;
        if (previousPlayer) {
          try { previousPlayer.pause(); } catch { /* уже остановлен */ }
          try { previousPlayer.release(); } catch { /* уже освобождён */ }
        }
        const previousStored = storedRef.current;
        storedRef.current = null;
        previousStored?.dispose();
      };

      // Subscribe before awaiting WAV readiness. This closes the small gap in
      // which a native decoder error could arrive after the ready event but
      // before the startup-error listener was attached.
      const startInstrumentAttempt = async (source: Stored, fallback: boolean): Promise<AudioPlayer> => {
        startupMode = fallback ? 'mono' : 'stereo';
        playerReadyMs = 0;
        playConfirmationMs = 0;
        progressConfirmationMs = 0;
        toPlayingMs = 0;
        toProgressMs = 0;
        playingConfirmed = false;
        progressConfirmed = false;
        const playerReadyStartedAt = monotonicNow();
        const attemptPlayer = createInstrumentPlayer(fallback);
        let playbackWasActive = false;
        let startupComplete = false;
        let startupError: Error | null = null;
        playbackStage = 'подписка на статус аудиоплеера';
        const statusSubscription = attemptPlayer.addListener('playbackStatusUpdate', (status) => {
          if (playerRef.current !== attemptPlayer) return;
          if (status.error) {
            const nativeError = new Error(status.error);
            if (!startupComplete) {
              startupError = nativeError;
              return;
            }
            setError(describeAudioPlaybackFailure('активное воспроизведение', nativeError));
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

        if (my === tokenRef.current && playerRef.current === attemptPlayer) {
          statusSubscriptionRef.current = statusSubscription;
        } else {
          statusSubscription.remove();
        }

        if (startupError) throw startupError;
        playbackStage = fallback ? 'подключение резервного моно WAV' : 'подключение стерео WAV';
        attemptPlayer.replace({ uri: source.uri });
        // replace() may emit a native error synchronously. Check the primary
        // listener before the readiness helper subscribes to future events.
        if (startupError) throw startupError;
        playbackStage = fallback ? 'загрузка резервного моно WAV' : 'загрузка стерео WAV в аудиоплеер';
        await waitForAudioPlayerReady(attemptPlayer, 10000, readinessController.signal);
        playerReadyMs = elapsedMilliseconds(playerReadyStartedAt);
        if (my !== tokenRef.current) {
          throw new Error('Запуск урока отменён во время загрузки аудио.');
        }
        if (startupError) throw startupError;

        playbackStage = 'настройка скорости воспроизведения';
        configureLessonPlaybackRate(attemptPlayer, cur.speed);
        playbackStage = 'подготовка позиции упражнения';
        if (initialRange) {
          await attemptPlayer.seekTo(initialRange.startSec);
        }
        if (my !== tokenRef.current) {
          throw new Error('Запуск урока отменён перед началом воспроизведения.');
        }
        if (startupError) throw startupError;

        playbackStage = 'запуск аудио';
        const playStartedAt = monotonicNow();
        attemptPlayer.play();
        playbackStage = 'подтверждение запуска';
        await waitForPlaybackStart(
          () => attemptPlayer.playing,
          (listener) => attemptPlayer.addListener('playbackStatusUpdate', listener),
          5000,
          readinessController.signal,
          () => startupError,
        );
        playingConfirmed = true;
        playConfirmationMs = elapsedMilliseconds(playStartedAt);
        toPlayingMs = elapsedMilliseconds(startupStartedAt);
        playbackStage = 'проверка движения аудиопозиции';
        const progressStartedAt = monotonicNow();
        await waitForPlaybackProgress(
          () => attemptPlayer.currentTime,
          (listener) => attemptPlayer.addListener('playbackStatusUpdate', listener),
          3000,
          0.02,
          readinessController.signal,
          () => startupError,
        );
        if (startupError) throw startupError;
        progressConfirmed = true;
        progressConfirmationMs = elapsedMilliseconds(progressStartedAt);
        toProgressMs = elapsedMilliseconds(startupStartedAt);
        startupComplete = true;
        if (my === tokenRef.current && playerRef.current === attemptPlayer) {
          setStartupMetrics({
            mode: startupMode,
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
        }
        return attemptPlayer;
      };

      player = await runWithInstrumentMonoFallback({
        canRetry: () => canRetryInstrumentMonoPlayback({
          platform: Platform.OS,
          cancelled: readinessController.signal.aborted,
          requestIsCurrent: my === tokenRef.current,
          sourceChannels: inspectPcmWav(rendered.wav).channels,
        }),
        tryStereo: () => startInstrumentAttempt(stored, false),
        releaseFailedAttempt: releasePlayerForRetry,
        tryMono: async () => {
          playbackStage = 'подготовка резервного моно WAV';
          const monoStored = await persist(downmixPcmWavToMono(rendered.wav));
          if (my !== tokenRef.current) {
            monoStored.dispose();
            throw new Error('Запуск урока отменён до создания резервного аудиоплеера.');
          }
          storedRef.current = monoStored;
          return startInstrumentAttempt(monoStored, true);
        },
      });
      if (my !== tokenRef.current) return;

      playbackStage = 'циклическое воспроизведение';
      previousPositionRef.current = initialRange?.startSec ?? 0;
      timerRef.current = setInterval(() => {
        const pos = player.currentTime % rendered.loopSec;
        const range = getLessonLoopRange(
          rendered.onsets,
          latest.current.loopStartIndex,
          latest.current.loopEndIndex,
          rendered.loopSec,
        );
        const previous = previousPositionRef.current;
        const wrapped = previous !== null && pos + 0.02 < previous;
        previousPositionRef.current = pos;

        const reachedEnd = !!range && (
          pos >= range.endSec - 0.025 ||
          (range.endSec >= rendered.loopSec - 0.015 && wrapped)
        );

        if (range && reachedEnd && !seekingRef.current) {
          seekingRef.current = true;
          previousPositionRef.current = range.startSec;
          void player.seekTo(range.startSec).catch(() => undefined).finally(() => {
            seekingRef.current = false;
            if (playerRef.current === player && playingRef.current) {
              if (activeRef.current !== range.startIndex) {
                activeRef.current = range.startIndex;
                setActive(range.startIndex);
              }
            }
          });
          return;
        }
        const nextActive = onsetIndexAt(rendered.onsets, pos);
        if (activeRef.current !== nextActive) {
          activeRef.current = nextActive;
          setActive(nextActive);
        }
      }, 40);
    } catch (error) {
      if (my === tokenRef.current) {
        const failureStage = error instanceof LessonStartupPreparationError ? error.stage : playbackStage;
        setStartupMetrics({
          mode: startupMode,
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

  // Warm the current lesson after its screen has settled. Keep this inside
  // the existing focus lifecycle so a single navigation cleanup owns both
  // the prepared WAV and the player. latest.current avoids restarting the
  // focus effect when tempo or metronome settings change.
  useFocusEffect(
    useCallback(() => {
      const current = latest.current;
      warmupCancelRef.current = schedulePieceAudioWarmup(
        {
          score: current.score,
          bpm: current.bpm,
          metronome: current.metronome,
          timbre: current.timbre,
        },
        {
          isPlaybackBusy: () => playingRef.current,
          getRequest: () => {
            const latestRequest = latest.current;
            return {
              score: latestRequest.score,
              bpm: latestRequest.bpm,
              metronome: latestRequest.metronome,
              timbre: latestRequest.timbre,
            };
          },
        },
      );
      return () => stop();
    }, [stop]),
  );

  // Другое упражнение: остановить предыдущее
  useEffect(() => {
    stop();
  }, [id, stop]);

  // Громкость и скорость меняются без пересборки WAV и без сброса позиции.
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    try {
      configureAudibleOutput(player, volume);
      configureLessonPlaybackRate(player, speed);
    } catch (error) {
      setError(describeAudioPlaybackFailure('настройка скорости воспроизведения', error));
      stop();
    }
  }, [volume, speed, stop]);

  // Изменили темп, метроном или тембр во время игры: пересобрать звук
  useEffect(() => {
    if (!playingRef.current) return undefined;
    const t = setTimeout(() => {
      if (playingRef.current) void start();
    }, 300);
    return () => clearTimeout(t);
  }, [bpm, metronome, timbre, start]);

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

  return { playing, preparing, active, error, startupMetrics, toggle, stop };
}
