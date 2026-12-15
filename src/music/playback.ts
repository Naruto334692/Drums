/** Безопасные настройки учебного проигрывателя. */
export const LESSON_SPEEDS = [0.75, 0.9, 1, 1.1, 1.25, 1.5] as const;
export const LESSON_VOLUMES = [0.25, 0.5, 0.75, 1] as const;

/** Current lesson UI has no mute option. Migrate legacy stored zero to an audible safe minimum. */
export function clampLessonVolume(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0.25, value)) : 0.8;
}

export function clampLessonSpeed(value: number): number {
  return Number.isFinite(value) ? Math.min(1.5, Math.max(0.5, value)) : 1;
}

/** Minimal Expo Audio surface for SDK 58; the documented method keeps rate changes explicit. */
export interface LessonPlaybackRateTarget {
  shouldCorrectPitch: boolean;
  setPlaybackRate(rate: number): void;
}

/**
 * Applies speed through the documented Expo Audio method. SDK 58 also documents
 * the playbackRate property; using this method gives the player a single explicit
 * rate-setting path shared by initial setup and live lesson-setting changes.
 */
export function configureLessonPlaybackRate(player: LessonPlaybackRateTarget, speed: number): void {
  player.shouldCorrectPitch = true;
  player.setPlaybackRate(clampLessonSpeed(speed));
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
 * B ends immediately before the next score onset (or at the end of the bar); malformed timelines are rejected.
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

  for (let index = startIndex; index <= endIndex; index++) {
    const onset = onsets[index];
    if (!Number.isFinite(onset) || onset < 0 || onset >= loopSec) return null;
    if (index > startIndex && onset <= onsets[index - 1]) return null;
  }

  const startSec = onsets[startIndex];
  const nextOnset = onsets[endIndex + 1];
  if (nextOnset !== undefined && (!Number.isFinite(nextOnset) || nextOnset <= onsets[endIndex] || nextOnset > loopSec)) {
    return null;
  }
  const endSec = nextOnset === undefined ? loopSec : nextOnset;

  if (endSec <= startSec + 0.015) return null;

  return { startIndex, endIndex, startSec, endSec };
}
