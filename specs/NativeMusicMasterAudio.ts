import {TurboModule, TurboModuleRegistry} from 'react-native';
export interface Spec extends TurboModule {
 readonly isRunning: () => boolean;
 readonly sampleRateHz: () => number;
 readonly bufferFrames: () => number;
 readonly requestedBufferFrames: () => number;
 readonly framesPerBurst: () => number;
 readonly bufferCapacityFrames: () => number;
 readonly bufferTunerAvailable: () => boolean;
 readonly activeVoiceCount: () => number;
 readonly currentFrame: () => number;
 readonly estimatedLatencyMs: () => number;
 readonly xRunCount: () => number;
 readonly callbackCount: () => number;
 readonly processedFrames: () => number;
 readonly silenceFrames: () => number;
 readonly callbackFailureCount: () => number;
 readonly streamErrorCount: () => number;
 readonly prepare: (sampleRateHz:number,bufferFrames:number) => boolean;
 readonly canSchedulePlucks: (count:number) => boolean;
 readonly schedulePluck: (startFrame:number,frequencyHz:number,gain:number,pan:number,seed:number,voiceId:number) => boolean;
 readonly schedulePluckRelease: (startFrame:number,voiceId:number,releaseFrames:number) => boolean;
 readonly scheduleTone: (startFrame:number,voiceId:number,frequencyHz:number,gain:number,pan:number,waveform:number) => boolean;
 readonly releaseTone: (startFrame:number,voiceId:number) => boolean;
 readonly stop: () => void;
}
export default TurboModuleRegistry.get<Spec>('MusicMasterAudio');
