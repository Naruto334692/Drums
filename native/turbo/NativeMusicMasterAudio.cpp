#include "NativeMusicMasterAudio.h"
#include <cmath>
#include <cstdint>
#include <utility>
namespace facebook::react {
namespace {
bool isIntegerInRange(double v,double lo,double hi) noexcept {
  return std::isfinite(v) && std::floor(v)==v && v>=lo && v<=hi;
}
}
NativeMusicMasterAudio::NativeMusicMasterAudio(std::shared_ptr<CallInvoker> jsInvoker)
  : NativeMusicMasterAudioCxxSpec(std::move(jsInvoker)) {}
NativeMusicMasterAudio::~NativeMusicMasterAudio() { output_.stop(); }
bool NativeMusicMasterAudio::isRunning(jsi::Runtime&) { return output_.isRunning(); }
double NativeMusicMasterAudio::sampleRateHz(jsi::Runtime&) { return output_.sampleRateHz(); }
double NativeMusicMasterAudio::bufferFrames(jsi::Runtime&) { return output_.bufferFrames(); }
double NativeMusicMasterAudio::requestedBufferFrames(jsi::Runtime&) { return output_.requestedBufferFrames(); }
double NativeMusicMasterAudio::framesPerBurst(jsi::Runtime&) { return output_.framesPerBurst(); }
double NativeMusicMasterAudio::bufferCapacityFrames(jsi::Runtime&) { return output_.bufferCapacityFrames(); }
bool NativeMusicMasterAudio::bufferTunerAvailable(jsi::Runtime&) { return output_.bufferTunerAvailable(); }
double NativeMusicMasterAudio::activeVoiceCount(jsi::Runtime&) { return output_.activeVoiceCount();}
double NativeMusicMasterAudio::currentFrame(jsi::Runtime&) { return static_cast<double>(output_.currentFrame()); }
double NativeMusicMasterAudio::estimatedLatencyMs(jsi::Runtime&) { return output_.estimatedLatencyMs(); }
double NativeMusicMasterAudio::xRunCount(jsi::Runtime&) { return static_cast<double>(output_.xRunCount()); }
double NativeMusicMasterAudio::callbackCount(jsi::Runtime&) { return output_.callbackCount(); }
double NativeMusicMasterAudio::processedFrames(jsi::Runtime&) { return output_.processedFrames(); }
double NativeMusicMasterAudio::silenceFrames(jsi::Runtime&) { return output_.silenceFrames(); }
double NativeMusicMasterAudio::callbackFailureCount(jsi::Runtime&) { return output_.callbackFailureCount(); }
double NativeMusicMasterAudio::streamErrorCount(jsi::Runtime&) { return output_.streamErrorCount(); }
bool NativeMusicMasterAudio::prepare(jsi::Runtime&,double rate,double frames) {
  if (!isIntegerInRange(rate,8000,192000) || !isIntegerInRange(frames,16,4096)) return false;
  return output_.prepare(static_cast<std::int32_t>(rate),static_cast<std::int32_t>(frames));
}
bool NativeMusicMasterAudio::canSchedulePlucks(jsi::Runtime&,double count) {
  if (!isIntegerInRange(count,1,64)) return false;
  return output_.canSchedulePlucks(static_cast<std::size_t>(count));
}
bool NativeMusicMasterAudio::schedulePluck(jsi::Runtime&,double frame,double frequency,
    double gain,double pan,double seed,double voiceId) {
  constexpr double maxSafe=9007199254740991.0, maxU32=4294967295.0;
  if (!isIntegerInRange(frame,0,maxSafe)||!std::isfinite(frequency)||
      !std::isfinite(gain)||!std::isfinite(pan)||!isIntegerInRange(seed,0,maxU32)||
      !isIntegerInRange(voiceId,1,maxU32)) return false;
  return output_.schedulePluck(static_cast<std::uint64_t>(frame),static_cast<float>(frequency),
      static_cast<float>(gain),static_cast<float>(pan),static_cast<std::uint32_t>(seed),
      static_cast<std::uint32_t>(voiceId));
}
bool NativeMusicMasterAudio::schedulePluckRelease(jsi::Runtime&,double frame,
    double voiceId,double releaseFrames) {
  constexpr double maxSafe=9007199254740991.0, maxU32=4294967295.0;
  if (!isIntegerInRange(frame,0,maxSafe)||!isIntegerInRange(voiceId,1,maxU32)||
      !isIntegerInRange(releaseFrames,1,192000)) return false;
  return output_.schedulePluckRelease(static_cast<std::uint64_t>(frame),
      static_cast<std::uint32_t>(voiceId),static_cast<std::uint32_t>(releaseFrames));
}
bool NativeMusicMasterAudio::scheduleTone(jsi::Runtime&,double frame,double voiceId,
    double frequency,double gain,double pan,double waveform) {
  constexpr double maxSafe=9007199254740991.0, maxU32=4294967295.0;
  if (!isIntegerInRange(frame,0,maxSafe)||!isIntegerInRange(voiceId,0,maxU32)||
      !std::isfinite(frequency)||!std::isfinite(gain)||!std::isfinite(pan)||
      !isIntegerInRange(waveform,0,3)) return false;
  const auto shape=static_cast<music_master::audio::SynthWaveform>(static_cast<std::uint8_t>(waveform));
  return output_.scheduleTone(static_cast<std::uint64_t>(frame),static_cast<std::uint32_t>(voiceId),
      static_cast<float>(frequency),static_cast<float>(gain),static_cast<float>(pan),shape);
}
bool NativeMusicMasterAudio::releaseTone(jsi::Runtime&,double frame,double voiceId) {
  constexpr double maxSafe=9007199254740991.0, maxU32=4294967295.0;
  if (!isIntegerInRange(frame,0,maxSafe)||!isIntegerInRange(voiceId,0,maxU32)) return false;
  return output_.releaseTone(static_cast<std::uint64_t>(frame),static_cast<std::uint32_t>(voiceId));
}
void NativeMusicMasterAudio::stop(jsi::Runtime&) { output_.stop(); }
}
