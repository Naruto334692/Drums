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
