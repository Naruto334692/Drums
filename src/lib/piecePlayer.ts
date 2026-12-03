/**
 * Проигрыватель упражнения для струнных и синтезатора. Звук с метрономом считается в один зацикленный WAV
 * (music/audio.ts); подсветка ноты берётся из позиции воспроизведения, а не из таймера, поэтому не уезжает от звука.
 */
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { onsetIndexAt, renderPiece, type Rendered, type Timbre } from '../music/audio';
import type { Score } from '../music/core';
import { clampLessonSpeed, clampLessonVolume } from '../music/playback';
import { ensureAudioMode, persist, type Stored } from './player';

export interface PiecePlayer {
  playing: boolean;
  /** Звук ещё считается (кнопка уже нажата) */
  preparing: boolean;
  /** Номер звучащей ноты или null, когда не играет */
  active: number | null;
  toggle: () => void;
  stop: () => void;
}

export function usePiecePlayer(id: string, score: Score, bpm: number, metronome: boolean, timbre: Timbre, volume = 0.8, speed = 1): PiecePlayer {
  const [playing, setPlaying] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [active, setActive] = useState<number | null>(null);

  const playerRef = useRef<AudioPlayer | null>(null);
  const storedRef = useRef<Stored | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const tokenRef = useRef(0);
  const playingRef = useRef(false);
  const latest = useRef({ score, bpm, metronome, timbre, volume, speed });
  latest.current = { score, bpm, metronome, timbre, volume, speed };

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
    setPreparing(false);
    setActive(null);
  }, [teardown]);

  const start = useCallback(async () => {
    const my = ++tokenRef.current;
    playingRef.current = true;
    teardown();
    setPlaying(true);
    setPreparing(true);
    await ensureAudioMode();
    // Пауза в один кадр, чтобы кнопка и индикатор успели обновиться до тяжёлого расчёта
    await new Promise<void>((resolve) => setTimeout(resolve, 30));
    if (my !== tokenRef.current) return;

    const cur = latest.current;
    try {
      const rendered: Rendered = renderPiece(cur.score, cur.bpm, cur.metronome, cur.timbre);
      const stored = persist(rendered.wav);
      if (my !== tokenRef.current) {
        stored.dispose();
        return;
      }
      storedRef.current = stored;
      const player = createAudioPlayer({ uri: stored.uri });
      player.loop = true;
      player.volume = clampLessonVolume(cur.volume);
      // Expo Audio supports pitch correction for playback-rate changes on Android, iOS and web.
      player.shouldCorrectPitch = true;
      player.playbackRate = clampLessonSpeed(cur.speed);
      playerRef.current = player;
      player.play();
      setPreparing(false);
      timerRef.current = setInterval(() => {
        const pos = player.currentTime % rendered.loopSec;
        setActive(onsetIndexAt(rendered.onsets, pos));
      }, 40);
    } catch {
      if (my === tokenRef.current) stop();
    }
  }, [teardown, stop]);

  const toggle = useCallback(() => {
    if (playingRef.current) stop();
    else void start();
  }, [start, stop]);

  // Другое упражнение: остановить предыдущее
  useEffect(() => {
    stop();
  }, [id, stop]);

  // Громкость и скорость меняются без пересборки WAV и без сброса позиции.
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    try {
      player.volume = clampLessonVolume(volume);
      player.shouldCorrectPitch = true;
      player.playbackRate = clampLessonSpeed(speed);
    } catch {
      /* проигрыватель мог завершить работу в этот момент */
    }
  }, [volume, speed]);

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

  return { playing, preparing, active, toggle, stop };
}
