export interface NativeAudioConfig { sampleRateHz: number; bufferFrames: number; }
export interface NativePluckCommand { startFrame: number; frequencyHz: number; gain: number; pan: number; seed: number; voiceId: number; }
export interface NativePluckRelease { startFrame: number; voiceId: number; releaseFrames: number; }
export type NativeSynthWaveform = 0 | 1 | 2 | 3;
export interface NativeToneCommand {
  startFrame: number; voiceId: number; frequencyHz: number;
  gain: number; pan: number; waveform: NativeSynthWaveform;
}
export interface NativeToneRelease { startFrame: number; voiceId: number; }

export function isValidNativeAudioConfig(config: NativeAudioConfig): boolean {
  return Number.isFinite(config.sampleRateHz) &&
    config.sampleRateHz >= 8000 && config.sampleRateHz <= 192000 &&
    Number.isInteger(config.bufferFrames) &&
    config.bufferFrames >= 16 && config.bufferFrames <= 4096;
}

export function isValidNativePluckCommand(command: NativePluckCommand, sampleRateHz: number): boolean {
  return Number.isSafeInteger(command.startFrame) && command.startFrame >= 0 &&
    Number.isFinite(sampleRateHz) && sampleRateHz >= 8000 && sampleRateHz <= 192000 &&
    Number.isFinite(command.frequencyHz) && command.frequencyHz >= 20 &&
    command.frequencyHz <= 2000 && command.frequencyHz < sampleRateHz / 2 &&
    Number.isFinite(command.gain) && command.gain >= 0 && command.gain <= 2 &&
    Number.isFinite(command.pan) && command.pan >= -1 && command.pan <= 1 &&
    Number.isInteger(command.seed) && command.seed >= 0 && command.seed <= 0xffffffff &&
    Number.isSafeInteger(command.voiceId) && command.voiceId >= 1 && command.voiceId <= 0xffffffff;
}

export function isValidNativePluckRelease(command: NativePluckRelease): boolean {
  return Number.isSafeInteger(command.startFrame) && command.startFrame >= 0 &&
    Number.isSafeInteger(command.voiceId) && command.voiceId >= 1 && command.voiceId <= 0xffffffff &&
    Number.isInteger(command.releaseFrames) && command.releaseFrames >= 1 && command.releaseFrames <= 192000;
}

export function isValidNativeToneCommand(command: NativeToneCommand, sampleRateHz: number): boolean {
  return Number.isSafeInteger(command.startFrame) && command.startFrame >= 0 &&
    Number.isSafeInteger(command.voiceId) && command.voiceId >= 0 && command.voiceId <= 0xffffffff &&
    Number.isFinite(sampleRateHz) && sampleRateHz >= 8000 && sampleRateHz <= 192000 &&
    Number.isFinite(command.frequencyHz) && command.frequencyHz >= 20 &&
    command.frequencyHz <= 20000 && command.frequencyHz < sampleRateHz / 2 &&
    Number.isFinite(command.gain) && command.gain >= 0 && command.gain <= 2 &&
    Number.isFinite(command.pan) && command.pan >= -1 && command.pan <= 1 &&
    Number.isInteger(command.waveform) && command.waveform >= 0 && command.waveform <= 3;
}

export function isValidNativeToneRelease(command: NativeToneRelease): boolean {
  return Number.isSafeInteger(command.startFrame) && command.startFrame >= 0 &&
    Number.isSafeInteger(command.voiceId) && command.voiceId >= 0 && command.voiceId <= 0xffffffff;
}
