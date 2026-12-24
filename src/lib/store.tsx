import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_MODEL } from '../ai/llm';
import { cleanKey, keyLooksValid } from '../ai/llm';
import { loadKey, saveKey } from '../ai/secret';

const KEY = 'barabany.v1';
export const MIN_TEMPO = 40;
export const MAX_TEMPO = 160;

type Appearance = 'dark' | 'light';

interface Saved {
  learned: number[];
  appearance?: Appearance;
  limeGlow?: boolean;
  tempo: number;
  metronome: boolean;
  /** ИИ-учитель включён */
  teacher: boolean;
  /** Спрашивать нейросеть (нужен свой ключ) */
  neural: boolean;
  model: string;
}

interface Store {
  ready: boolean;
  appearance: Appearance;
  limeGlow: boolean;
  learned: Set<number>;
  tempo: number;
  metronome: boolean;
  teacher: boolean;
  neural: boolean;
  model: string;
  /** Ключ нейросети, введённый пользователем; лежит в защищённом хранилище телефона */
  apiKey: string;
  setAppearance: (mode: Appearance) => void;
  setLimeGlow: (on: boolean) => void;
  setTeacher: (on: boolean) => void;
  setNeural: (on: boolean) => void;
  setModel: (m: string) => void;
  /** Сохранить ключ (пустая строка удаляет). Возвращает false, если сохранить не удалось */
  setApiKey: (k: string) => Promise<boolean>;
  toggleLearned: (id: number) => void;
  setTempo: (bpm: number) => void;
  setMetronome: (on: boolean) => void;
  resetProgress: () => void;
}

const Ctx = createContext<Store | null>(null);

export const clampTempo = (v: number) => Math.max(MIN_TEMPO, Math.min(MAX_TEMPO, Math.round(v)));

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [appearance, setAppearanceState] = useState<Appearance>('dark');
  const [limeGlow, setLimeGlowState] = useState(true);
  const [learned, setLearned] = useState<Set<number>>(new Set());
  const [tempo, setTempoState] = useState(70);
  const [metronome, setMetronomeState] = useState(true);
  const [teacher, setTeacherState] = useState(true);
  const [neural, setNeuralState] = useState(false);
  const [model, setModelState] = useState(DEFAULT_MODEL);
  const [apiKey, setApiKeyState] = useState('');
  const loaded = useRef(false);

  // Загрузка сохранённого состояния. Если хранилище недоступно, приложение работает без сохранения.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(KEY);
        if (raw && alive) {
          const s = JSON.parse(raw) as Partial<Saved>;
          if (s.appearance === 'dark' || s.appearance === 'light') setAppearanceState(s.appearance);
          if (typeof s.limeGlow === 'boolean') setLimeGlowState(s.limeGlow);
          if (Array.isArray(s.learned)) setLearned(new Set(s.learned.filter((n) => Number.isInteger(n))));
          if (typeof s.tempo === 'number') setTempoState(clampTempo(s.tempo));
          if (typeof s.metronome === 'boolean') setMetronomeState(s.metronome);
          if (typeof s.teacher === 'boolean') setTeacherState(s.teacher);
          if (typeof s.neural === 'boolean') setNeuralState(s.neural);
          if (typeof s.model === 'string' && s.model.trim()) setModelState(s.model.trim().slice(0, 80));
        }
      } catch {
        /* пустое хранилище */
      }
      const k = await loadKey();
      if (alive && k) setApiKeyState(k);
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
    const s: Saved = { learned: [...learned].sort((a, b) => a - b), tempo, metronome, teacher, neural, model, appearance, limeGlow };
    AsyncStorage.setItem(KEY, JSON.stringify(s)).catch(() => undefined);
  }, [learned, tempo, metronome, teacher, neural, model, appearance, limeGlow]);

  const setApiKey = useCallback(async (k: string) => {
    const v = cleanKey(k);
    if (v && !keyLooksValid(v)) return false;
    const ok = await saveKey(v);
    if (ok) setApiKeyState(v);
    return ok;
  }, []);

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
      appearance,
      limeGlow,
      learned,
      tempo,
      metronome,
      teacher,
      neural,
      model,
      apiKey,
      setAppearance: setAppearanceState,
      setLimeGlow: setLimeGlowState,
      setTeacher: setTeacherState,
      setNeural: setNeuralState,
      setModel: (m: string) => setModelState(m.trim().slice(0, 80) || DEFAULT_MODEL),
      setApiKey,
      toggleLearned,
      setTempo: (bpm: number) => setTempoState(clampTempo(bpm)),
      setMetronome: setMetronomeState,
      resetProgress: () => setLearned(new Set()),
    }),
    [ready, appearance, limeGlow, learned, tempo, metronome, teacher, neural, model, apiKey, setApiKey, toggleLearned],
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
