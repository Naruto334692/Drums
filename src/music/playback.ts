/** Безопасные настройки учебного проигрывателя. */
export const LESSON_SPEEDS = [0.75, 0.9, 1, 1.1, 1.25, 1.5] as const;
export const LESSON_VOLUMES = [0.25, 0.5, 0.75, 1] as const;

export function clampLessonVolume(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.8;
}

export function clampLessonSpeed(value: number): number {
  return Number.isFinite(value) ? Math.min(1.5, Math.max(0.5, value)) : 1;
}


export interface LessonSettings {
  volume: number;
  speed: number;
}

/** Настройки по умолчанию для нового устройства или повреждённой записи. */
export const DEFAULT_LESSON_SETTINGS: Readonly<LessonSettings> = {
  volume: 0.8,
  speed: 1,
};

/** Нормализует данные из локального хранилища, не доверяя их формату. */
export function normalizeLessonSettings(value: unknown): LessonSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...DEFAULT_LESSON_SETTINGS };
  }
  const input = value as Record<string, unknown>;
  return {
    volume: typeof input.volume === 'number'
      ? clampLessonVolume(input.volume)
      : DEFAULT_LESSON_SETTINGS.volume,
    speed: typeof input.speed === 'number'
      ? clampLessonSpeed(input.speed)
      : DEFAULT_LESSON_SETTINGS.speed,
  };
}

/** Безопасно читает JSON настроек; при ошибке возвращает значения по умолчанию. */
export function parseLessonSettings(raw: string | null): LessonSettings {
  if (!raw) return { ...DEFAULT_LESSON_SETTINGS };
  try {
    return normalizeLessonSettings(JSON.parse(raw) as unknown);
  } catch {
    return { ...DEFAULT_LESSON_SETTINGS };
  }
}


export interface LessonLoopRange {
  startIndex: number;
  endIndex: number;
  startSec: number;
  endSec: number;
}

/**
 * Converts inclusive A–B score positions into a safe playback interval.
 * B ends immediately before the next score onset (or at the end of the bar).
 */
export function getLessonLoopRange(
  onsets: readonly number[],
  startIndex: number | null,
  endIndex: number | null,
  loopSec: number,
): LessonLoopRange | null {
  if (
    !Number.isFinite(loopSec) || loopSec <= 0 ||
    startIndex === null || endIndex === null ||
    !Number.isInteger(startIndex) || !Number.isInteger(endIndex) ||
    startIndex < 0 || endIndex < startIndex ||
    endIndex >= onsets.length
  ) return null;

  const startSec = onsets[startIndex];
  const nextOnset = onsets[endIndex + 1];
  const endSec = nextOnset === undefined ? loopSec : Math.min(loopSec, nextOnset);

  if (!Number.isFinite(startSec) || !Number.isFinite(endSec)) return null;
  if (startSec < 0 || startSec >= loopSec || endSec <= startSec + 0.015) return null;

  return { startIndex, endIndex, startSec, endSec };
}
