import {TurboModule, TurboModuleRegistry} from 'react-native';

/**
 * Native control-plane contract for the sample-frame audio engine.
 *
 * The future Android/iOS device backends own the audio callback. JavaScript
 * only submits bounded control commands; it must never render PCM buffers.
 */
export interface Spec extends TurboModule {
  readonly isRunning: () => boolean;
  readonly sampleRateHz: () => number;
  readonly bufferFrames: () => number;
  readonly activeVoiceCount: () => number;
  readonly currentFrame: () => number;

  readonly prepare: (sampleRateHz: number, bufferFrames: number) => boolean;
  readonly schedulePluck: (
    startFrame: number,
    frequencyHz: number,
    gain: number,
    pan: number,
    seed: number,
  ) => boolean;
  readonly stop: () => void;
}

export default TurboModuleRegistry.get<Spec>('MusicMasterAudio');
