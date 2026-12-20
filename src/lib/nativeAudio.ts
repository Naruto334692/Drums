import NativeMusicMasterAudio from '../../specs/NativeMusicMasterAudio';
import {
  isValidNativeAudioConfig, isValidNativePluckCommand,
  isValidNativeToneCommand, isValidNativeToneRelease,
  type NativeAudioConfig, type NativePluckCommand,
  type NativeToneCommand, type NativeToneRelease,
} from './nativeAudioValidation';

export interface NativeAudioDiagnostics {
  estimatedLatencyMs: number | null;
  xRunCount: number | null;
}

export function getNativeAudioDiagnostics(): NativeAudioDiagnostics {
  const native = NativeMusicMasterAudio;
  if (native == null) return { estimatedLatencyMs: null, xRunCount: null };
  const latency = native.estimatedLatencyMs();
  const xruns = native.xRunCount();
  return {
    estimatedLatencyMs: Number.isFinite(latency) && latency >= 0 ? latency : null,
    xRunCount: Number.isInteger(xruns) && xruns >= 0 ? xruns : null,
  };
}
export interface NativeAudioStatus {
  available: boolean; running: boolean; sampleRateHz: number;
  bufferFrames: number; activeVoices: number; currentFrame: number;
}

export function getNativeAudioStatus(): NativeAudioStatus {
  const native = NativeMusicMasterAudio;
  if (native == null) return {
    available: false, running: false, sampleRateHz: 0,
    bufferFrames: 0, activeVoices: 0, currentFrame: 0,
  };
  return {
    available: true, running: native.isRunning(),
    sampleRateHz: native.sampleRateHz(), bufferFrames: native.bufferFrames(),
    activeVoices: native.activeVoiceCount(), currentFrame: native.currentFrame(),
  };
}

export function prepareNativeAudio(config: NativeAudioConfig): boolean {
  if (NativeMusicMasterAudio == null || !isValidNativeAudioConfig(config)) return false;
  return NativeMusicMasterAudio.prepare(config.sampleRateHz, config.bufferFrames);
}

export function scheduleNativePluck(command: NativePluckCommand, sampleRateHz: number): boolean {
  const native = NativeMusicMasterAudio;
  if (native == null || !isValidNativePluckCommand(command, sampleRateHz)) return false;
  return native.schedulePluck(command.startFrame, command.frequencyHz, command.gain, command.pan, command.seed);
}

export function scheduleNativeTone(command: NativeToneCommand, sampleRateHz: number): boolean {
  const native = NativeMusicMasterAudio;
  if (native == null || !isValidNativeToneCommand(command, sampleRateHz)) return false;
  return native.scheduleTone(command.startFrame, command.voiceId, command.frequencyHz,
    command.gain, command.pan, command.waveform);
}

export function releaseNativeTone(command: NativeToneRelease): boolean {
  const native = NativeMusicMasterAudio;
  if (native == null || !isValidNativeToneRelease(command)) return false;
  return native.releaseTone(command.startFrame, command.voiceId);
}

export function stopNativeAudio(): void {
  NativeMusicMasterAudio?.stop();
}
