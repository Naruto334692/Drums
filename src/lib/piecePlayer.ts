/**
 * Проигрыватель упражнения для струнных и синтезатора. Звук с метрономом считается в один зацикленный WAV
 * (music/audio.ts); подсветка ноты берётся из позиции воспроизведения, а не из таймера, поэтому не уезжает от звука.
 */
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { onsetIndexAt, renderPieceCached, type Rendered, type Timbre } from '../music/audio';
import type { Score } from '../music/core';
import { configureLessonPlaybackRate, getLessonLoopRange } from '../music/playback';
import { configureAudibleOutput, describeAudioPlaybackFailure, shouldTreatPlaybackStopAsInterruption } from '../music/audioOutput';
import { ensureAudioMode, persist, waitForAudioPlayerReady, type Stored } from './player';
import { waitForPlaybackProgress, waitForPlaybackStart } from '../music/audioPlaybackGate';

export interface PiecePlayer {
  playing: boolean;
  /** Звук ещё считается (кнопка уже нажата) */
  preparing: boolean;
  /** Номер звучащей ноты или null, когда не играет */
  active: number | null;
  error: string | null;
  toggle: () => void;
  stop: () => void;
}

export function usePiecePlayer(id: string, score: Score, bpm: number, metronome: boolean, timbre: Timbre, volume = 0.8, speed = 1, loopStartIndex: number | null = null, loopEndIndex: number | null = null): PiecePlayer {
  const [playing, setPlaying] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const activeRef = useRef<number | null>(null);

  const playerRef = useRef<AudioPlayer | null>(null);
  const storedRef = useRef<Stored | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const tokenRef = useRef(0);
  const readinessAbortRef = useRef<AbortController | null>(null);
  const statusSubscriptionRef = useRef<{ remove: () => void } | null>(null);
  const playingRef = useRef(false);
  const seekingRef = useRef(false);
  const previousPositionRef = useRef<number | null>(null);
  const latest = useRef({ score, bpm, metronome, timbre, volume, speed, loopStartIndex, loopEndIndex });
  latest.current = { score, bpm, metronome, timbre, volume, speed, loopStartIndex, loopEndIndex };

  const teardown = useCallback(() => {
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
    const my = ++tokenRef.current;
    playingRef.current = true;
    teardown();
    setPlaying(true);
    setPreparing(true);
    setError(null);
    // Пауза в один кадр, чтобы кнопка и индикатор успели обновиться до тяжёлого расчёта
    await new Promise<void>((resolve) => setTimeout(resolve, 30));
    if (my !== tokenRef.current) return;

    const cur = latest.current;
    let playbackStage = 'подготовка';
    try {
      playbackStage = 'настройка аудиосессии';
      await ensureAudioMode();
      if (my !== tokenRef.current) return;
      playbackStage = 'генерация мелодии';
      const rendered: Rendered = renderPieceCached(cur.score, cur.bpm, cur.metronome, cur.timbre);
      playbackStage = 'запись WAV в кэш';
      const stored = await persist(rendered.wav);
      if (my !== tokenRef.current) {
        stored.dispose();
        return;
      }
      storedRef.current = stored;
      playbackStage = 'создание аудиоплеера';
      const player = createAudioPlayer({ uri: stored.uri }, { updateInterval: 200 });
      playerRef.current = player;
      playbackStage = 'настройка аудиоплеера';
      player.loop = true;
      configureAudibleOutput(player, cur.volume);
      let playbackWasActive = false;
      playbackStage = 'подписка на статус аудиоплеера';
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

      playbackStage = 'настройка скорости воспроизведения';
      configureLessonPlaybackRate(player, cur.speed);
      playbackStage = 'подготовка позиции упражнения';
      const initialRange = getLessonLoopRange(
        rendered.onsets,
        cur.loopStartIndex,
        cur.loopEndIndex,
        rendered.loopSec,
      );
      if (initialRange) {
        await player.seekTo(initialRange.startSec);
      }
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
      setPreparing(false);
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

  return { playing, preparing, active, error, toggle, stop };
}
