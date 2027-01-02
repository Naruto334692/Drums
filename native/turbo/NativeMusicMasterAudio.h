#pragma once

#include <MusicMasterAudioSpecJSI.h>

#if defined(__APPLE__)
#include "../ios-audio/AudioUnitAudioOutput.h"
#else
#include "../android-audio/OboeAudioOutput.h"
#endif

#include <memory>

namespace facebook::react {

class NativeMusicMasterAudio final
    : public NativeMusicMasterAudioCxxSpec<NativeMusicMasterAudio> {
 public:
  explicit NativeMusicMasterAudio(std::shared_ptr<CallInvoker> jsInvoker);
  ~NativeMusicMasterAudio() override;

  bool isRunning(jsi::Runtime& runtime);
  double sampleRateHz(jsi::Runtime& runtime);
  double bufferFrames(jsi::Runtime& runtime);
  double requestedBufferFrames(jsi::Runtime& runtime);
  double framesPerBurst(jsi::Runtime& runtime);
  double bufferCapacityFrames(jsi::Runtime& runtime);
  bool bufferTunerAvailable(jsi::Runtime& runtime);
  double activeVoiceCount(jsi::Runtime& runtime);
  double currentFrame(jsi::Runtime& runtime);
  double estimatedLatencyMs(jsi::Runtime& runtime);
  double xRunCount(jsi::Runtime& runtime);
  double callbackCount(jsi::Runtime& runtime);
  double processedFrames(jsi::Runtime& runtime);
  double silenceFrames(jsi::Runtime& runtime);
  double callbackFailureCount(jsi::Runtime& runtime);
  double streamErrorCount(jsi::Runtime& runtime);

  bool prepare(jsi::Runtime& runtime, double sampleRateHz, double bufferFrames);
  bool canSchedulePlucks(jsi::Runtime& runtime, double count);
  bool schedulePluck(
      jsi::Runtime& runtime,
      double startFrame,
      double frequencyHz,
      double gain,
      double pan,
      double seed,
      double voiceId);
  bool schedulePluckRelease(
      jsi::Runtime& runtime,
      double startFrame,
      double voiceId,
      double releaseFrames);
  bool scheduleTone(
      jsi::Runtime& runtime,
      double startFrame,
      double voiceId,
      double frequencyHz,
      double gain,
      double pan,
      double waveform);
  bool releaseTone(jsi::Runtime& runtime, double startFrame, double voiceId);
  void stop(jsi::Runtime& runtime);

 private:
#if defined(__APPLE__)
  music_master::ios_audio::AudioUnitAudioOutput output_;
#else
  music_master::android_audio::OboeAudioOutput output_;
#endif
};

}  // namespace facebook::react
