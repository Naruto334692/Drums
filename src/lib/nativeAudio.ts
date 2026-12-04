import NativeMusicMasterAudio from '../../specs/NativeMusicMasterAudio';
import {
  isValidNativeAudioConfig,
  isValidNativePluckCommand,
  type NativeAudioConfig,
  type NativePluckCommand,
} from './nativeAudioValidation';

export interface NativeAudioStatus {
  available: boolean;
  running: boolean;
  sampleRateHz: number;
  bufferFrames: number;
  activeVoices: number;
  currentFrame: number;
}

export function getNativeAudioStatus(): NativeAudioStatus {
  const native = NativeMusicMasterAudio;
  if (native === null) {
    return {
      available: false,
      running: false,
      sampleRateHz: 0,
      bufferFrames: 0,
      activeVoices: 0,
      currentFrame: 0,
    };
  }

  return {
    available: true,
    running: native.isRunning(),
    sampleRateHz: native.sampleRateHz(),
    bufferFrames: native.bufferFrames(),
    activeVoices: native.activeVoiceCount(),
    currentFrame: native.currentFrame(),
  };
}

export function prepareNativeAudio(config: NativeAudioConfig): boolean {
  if (
    NativeMusicMasterAudio === null ||
    !isValidNativeAudioConfig(config)
  ) {
    return false;
  }
  return NativeMusicMasterAudio.prepare(config.sampleRateHz, config.bufferFrames);
}

export function scheduleNativePluck(
  command: NativePluckCommand,
  sampleRateHz: number,
): boolean {
  const native = NativeMusicMasterAudio;
  if (
    native === null ||
    !isValidNativePluckCommand(command, sampleRateHz)
  ) {
    return false;
  }

  return native.schedulePluck(
    command.startFrame,
    command.frequencyHz,
    command.gain,
    command.pan,
    command.seed,
  );
}

export function stopNativeAudio(): void {
  NativeMusicMasterAudio?.stop();
}
