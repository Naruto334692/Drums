import NativeMusicMasterAudio from '../../specs/NativeMusicMasterAudio';
import { readNativeAudioDiagnostics, readNativeAudioStatus, type NativeAudioDiagnosticsPort } from './nativeAudioDiagnostics';
import type { NativeLessonPluckPlan } from '../music/nativeLessonPlan';
import { submitNativePluckPlan } from '../music/nativePluckSubmission';
import {
  isValidNativeAudioConfig, isValidNativePluckCommand, isValidNativePluckRelease,
  isValidNativeToneCommand, isValidNativeToneRelease,
  type NativeAudioConfig, type NativePluckCommand, type NativePluckRelease,
  type NativeToneCommand, type NativeToneRelease,
} from './nativeAudioValidation';

export interface NativeAudioDiagnostics {
  estimatedLatencyMs: number | null;
  xRunCount: number | null;
  callbackCount: number | null;
  processedFrames: number | null;
  silenceFrames: number | null;
  callbackFailureCount: number | null;
  streamErrorCount: number | null;
  requestedBufferFrames: number | null;
  framesPerBurst: number | null;
  bufferCapacityFrames: number | null;
  bufferTunerAvailable: boolean | null;
}

export function getNativeAudioDiagnostics(): NativeAudioDiagnostics {
  return readNativeAudioDiagnostics(NativeMusicMasterAudio as NativeAudioDiagnosticsPort | null);
}

export interface NativeAudioStatus {
  available: boolean; running: boolean; sampleRateHz: number;
  bufferFrames: number; activeVoices: number; currentFrame: number;
}

export function getNativeAudioStatus(): NativeAudioStatus {
  return readNativeAudioStatus(NativeMusicMasterAudio as NativeAudioDiagnosticsPort | null);
}

export function prepareNativeAudio(config: NativeAudioConfig): boolean {
  if (NativeMusicMasterAudio == null || !isValidNativeAudioConfig(config)) return false;
  return NativeMusicMasterAudio.prepare(config.sampleRateHz, config.bufferFrames);
}

export function scheduleNativePluck(command: NativePluckCommand, sampleRateHz: number): boolean {
  const native = NativeMusicMasterAudio;
  if (native == null || !isValidNativePluckCommand(command, sampleRateHz)) return false;
  return native.schedulePluck(command.startFrame, command.frequencyHz, command.gain, command.pan, command.seed, command.voiceId);
}

export function releaseNativePluck(command: NativePluckRelease): boolean {
  const native = NativeMusicMasterAudio;
  if (native == null || !isValidNativePluckRelease(command)) return false;
  return native.schedulePluckRelease(command.startFrame, command.voiceId, command.releaseFrames);
}

/**
 * Submits a complete prevalidated lesson plan to the bounded native queue.
 * If an unexpected write fails after preflight, stop the stream before the WAV
 * fallback starts so already queued plucks cannot overlap the fallback audio.
 */
export function scheduleNativePluckPlan(plan: NativeLessonPluckPlan): boolean {
  const native = NativeMusicMasterAudio;
  if (native == null) return false;
  const status = getNativeAudioStatus();
  if (!status.running || status.sampleRateHz !== plan.sampleRateHz) return false;
  return submitNativePluckPlan(plan, status.sampleRateHz, {
    canSchedulePlucks: (count) => native.canSchedulePlucks(count),
    schedulePluck: (command) => native.schedulePluck(
      command.startFrame, command.frequencyHz, command.gain, command.pan, command.seed, command.voiceId),
    schedulePluckRelease: (command) => native.schedulePluckRelease(
      command.startFrame, command.voiceId, command.releaseFrames),
    stop: () => native.stop(),
  });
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
