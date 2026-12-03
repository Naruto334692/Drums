/** Безопасные настройки учебного проигрывателя. */
export const LESSON_SPEEDS = [0.75, 0.9, 1, 1.1, 1.25, 1.5] as const;
export const LESSON_VOLUMES = [0.25, 0.5, 0.75, 1] as const;

export function clampLessonVolume(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.8;
}

export function clampLessonSpeed(value: number): number {
  return Number.isFinite(value) ? Math.min(1.5, Math.max(0.5, value)) : 1;
}
