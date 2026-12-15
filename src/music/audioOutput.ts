import { clampLessonVolume } from './playback';

/** Always start audio unmuted and at an explicitly bounded lesson volume. */
export interface AudibleAudioOutput {
  muted: boolean;
  volume: number;
}

export function configureAudibleOutput(player: AudibleAudioOutput, volume = 1): void {
  player.muted = false;
  player.volume = clampLessonVolume(volume);
}

/** Buffering is transient; do not report it as an audio-focus interruption. */
export interface AudioPlaybackStatusLike {
  playing: boolean;
  isBuffering?: boolean;
  error?: string | null;
  mediaServicesDidReset?: boolean;
}

export function shouldTreatPlaybackStopAsInterruption(
  status: AudioPlaybackStatusLike,
  playbackWasActive: boolean,
): boolean {
  return playbackWasActive && !status.playing && status.isBuffering !== true && !status.error && status.mediaServicesDidReset !== true;
}

/** Adds the failing startup stage to native/player errors shown to the learner. */
export function describeAudioPlaybackFailure(stage: string, error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error);
  const safeStage = stage.trim().slice(0, 80) || 'неизвестный этап';
  const safeDetail = detail.trim().slice(0, 180) || 'нет дополнительной информации';
  return `Не удалось воспроизвести урок на этапе «${safeStage}»: ${safeDetail}`;
}
