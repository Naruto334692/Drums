export interface NativeAudioConfig {
  sampleRateHz: number;
  bufferFrames: number;
}

export interface NativePluckCommand {
  startFrame: number;
  frequencyHz: number;
  gain: number;
  pan: number;
  seed: number;
}

export function isValidNativeAudioConfig(config: NativeAudioConfig): boolean {
  return Number.isFinite(config.sampleRateHz) &&
    config.sampleRateHz >= 8000 &&
    config.sampleRateHz <= 192000 &&
    Number.isInteger(config.bufferFrames) &&
    config.bufferFrames >= 16 &&
    config.bufferFrames <= 4096;
}

export function isValidNativePluckCommand(
  command: NativePluckCommand,
  sampleRateHz: number,
): boolean {
  return Number.isSafeInteger(command.startFrame) &&
    command.startFrame >= 0 &&
    Number.isFinite(command.frequencyHz) &&
    command.frequencyHz >= 20 &&
    command.frequencyHz <= 2000 &&
    command.frequencyHz < sampleRateHz / 2 &&
    Number.isFinite(command.gain) &&
    command.gain >= 0 &&
    command.gain <= 2 &&
    Number.isFinite(command.pan) &&
    command.pan >= -1 &&
    command.pan <= 1 &&
    Number.isInteger(command.seed) &&
    command.seed >= 0 &&
    command.seed <= 0xffffffff;
}
