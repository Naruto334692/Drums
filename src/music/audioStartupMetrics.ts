/**
 * Local-only diagnostics for the software milestones of an audio start.
 * These timestamps do not measure the acoustic signal coming from the speaker.
 */
export type AudioStartupMode = 'stereo' | 'mono' | 'drums';

export interface AudioStartupMetrics {
  mode: AudioStartupMode;
  renderMs: number;
  wavPersistMs: number;
  audioSessionMs: number;
  playerReadyMs: number;
  playConfirmationMs: number;
  progressConfirmationMs: number;
  toPlayingMs: number;
  toProgressMs: number;
  playingConfirmed: boolean;
  progressConfirmed: boolean;
  failedStage?: string;
}

/** Prefer a monotonic high-resolution clock; Date.now is a compatibility fallback. */
export function monotonicNow(): number {
  const clock = (globalThis as unknown as { performance?: { now?: () => number } }).performance;
  return typeof clock?.now === 'function' ? clock.now() : Date.now();
}

export function elapsedMilliseconds(start: number, end = monotonicNow()): number {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.max(0, Math.round((end - start) * 10) / 10);
}

function safeMilliseconds(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

/** Compact Russian summary for the lesson screen. All data stays on-device. */
export function formatAudioStartupMetrics(metrics: AudioStartupMetrics): string {
  const playingWait = metrics.playingConfirmed ? `${safeMilliseconds(metrics.playConfirmationMs)} мс` : 'не подтверждено';
  const progressWait = metrics.progressConfirmed ? `${safeMilliseconds(metrics.progressConfirmationMs)} мс` : 'не подтверждено';
  const parts = [
    `PCM / кэш рендера ${safeMilliseconds(metrics.renderMs)} мс`,
    `WAV кэш / запись ${safeMilliseconds(metrics.wavPersistMs)} мс`,
    `аудиосессия ${safeMilliseconds(metrics.audioSessionMs)} мс`,
    `готовность плеера ${safeMilliseconds(metrics.playerReadyMs)} мс`,
    `ожидание playing ${playingWait}`,
    `ожидание движения позиции ${progressWait}`,
  ];
  const playing = metrics.playingConfirmed ? `${safeMilliseconds(metrics.toPlayingMs)} мс` : 'не подтверждено';
  const progress = metrics.progressConfirmed ? `${safeMilliseconds(metrics.toProgressMs)} мс` : 'не подтверждено';
  const result = [
    `От Play до playing: ${playing}`,
    `до движения позиции: ${progress}`,
    parts.join(' · '),
    `аудиоканал: ${metrics.mode}`,
  ];
  if (metrics.failedStage) result.push(`сбой: ${metrics.failedStage}`);
  result.push('Это программные метки, не измерение акустической задержки динамика.');
  return result.join(' · ');
}
