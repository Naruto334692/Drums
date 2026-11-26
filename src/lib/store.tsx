import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

const KEY = 'barabany.v1';
export const MIN_TEMPO = 40;
export const MAX_TEMPO = 160;

interface Saved {
  learned: number[];
  tempo: number;
  metronome: boolean;
}

interface Store {
  ready: boolean;
  learned: Set<number>;
  tempo: number;
  metronome: boolean;
  toggleLearned: (id: number) => void;
  setTempo: (bpm: number) => void;
  setMetronome: (on: boolean) => void;
  resetProgress: () => void;
}

const Ctx = createContext<Store | null>(null);

export const clampTempo = (v: number) => Math.max(MIN_TEMPO, Math.min(MAX_TEMPO, Math.round(v)));

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [learned, setLearned] = useState<Set<number>>(new Set());
  const [tempo, setTempoState] = useState(70);
  const [metronome, setMetronomeState] = useState(true);
  const loaded = useRef(false);

  // Загрузка сохранённого состояния. Если хранилище недоступно, приложение работает без сохранения.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(KEY);
        if (raw && alive) {
          const s = JSON.parse(raw) as Partial<Saved>;
          if (Array.isArray(s.learned)) setLearned(new Set(s.learned.filter((n) => Number.isInteger(n))));
          if (typeof s.tempo === 'number') setTempoState(clampTempo(s.tempo));
          if (typeof s.metronome === 'boolean') setMetronomeState(s.metronome);
        }
      } catch {
        /* пустое хранилище */
      }
      if (alive) {
        loaded.current = true;
        setReady(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!loaded.current) return;
    const s: Saved = { learned: [...learned].sort((a, b) => a - b), tempo, metronome };
    AsyncStorage.setItem(KEY, JSON.stringify(s)).catch(() => undefined);
  }, [learned, tempo, metronome]);

  const toggleLearned = useCallback((id: number) => {
    setLearned((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const value = useMemo<Store>(
    () => ({
      ready,
      learned,
      tempo,
      metronome,
      toggleLearned,
      setTempo: (bpm: number) => setTempoState(clampTempo(bpm)),
      setMetronome: setMetronomeState,
      resetProgress: () => setLearned(new Set()),
    }),
    [ready, learned, tempo, metronome, toggleLearned],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const v = useContext(Ctx);
  if (!v) throw new Error('StoreProvider отсутствует');
  return v;
}

/** Сколько ритмов из диапазона №a–№b выучено */
export function countLearned(learned: Set<number>, a: number, b: number): number {
  let n = 0;
  for (let id = a; id <= b; id++) if (learned.has(id)) n++;
  return n;
}
