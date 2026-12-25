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

/**
 * Preserve enough native error text to show both the stereo and mono retry
 * causes. Android codec/player messages often contain useful detail beyond
 * the previous 180-character limit. Keep a hard bound for a compact UI.
 */
export const AUDIO_PLAYBACK_ERROR_DETAIL_LIMIT = 640;

export function describeAudioPlaybackFailure(stage: string, error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error);
  const safeStage = stage.replace(/\s+/g, ' ').trim().slice(0, 80) || 'неизвестный этап';
  const safeDetail = detail.replace(/\s+/g, ' ').trim().slice(0, AUDIO_PLAYBACK_ERROR_DETAIL_LIMIT) ||
    'нет дополнительной информации';
  return `Не удалось воспроизвести урок на этапе «${safeStage}»: ${safeDetail}`;
}
