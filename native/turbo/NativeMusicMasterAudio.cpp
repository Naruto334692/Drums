#include "NativeMusicMasterAudio.h"

#include <cmath>
#include <cstdint>
#include <utility>

namespace facebook::react {
namespace {

bool isIntegerInRange(double value, double minimum, double maximum) noexcept {
  return std::isfinite(value) && std::floor(value) == value &&
      value >= minimum && value <= maximum;
}

}  // namespace

NativeMusicMasterAudio::NativeMusicMasterAudio(
    std::shared_ptr<CallInvoker> jsInvoker)
    : NativeMusicMasterAudioCxxSpec(std::move(jsInvoker)) {}

NativeMusicMasterAudio::~NativeMusicMasterAudio() {
  output_.stop();
}

bool NativeMusicMasterAudio::isRunning(jsi::Runtime& /*runtime*/) {
  return output_.isRunning();
}

double NativeMusicMasterAudio::sampleRateHz(jsi::Runtime& /*runtime*/) {
  return static_cast<double>(output_.sampleRateHz());
}

double NativeMusicMasterAudio::bufferFrames(jsi::Runtime& /*runtime*/) {
  return static_cast<double>(output_.bufferFrames());
}

double NativeMusicMasterAudio::activeVoiceCount(jsi::Runtime& /*runtime*/) {
  return static_cast<double>(output_.activeVoiceCount());
}

double NativeMusicMasterAudio::currentFrame(jsi::Runtime& /*runtime*/) {
  return static_cast<double>(output_.currentFrame());
}

bool NativeMusicMasterAudio::prepare(
    jsi::Runtime& /*runtime*/,
    double sampleRateHz,
    double bufferFrames) {
  if (!isIntegerInRange(sampleRateHz, 8000.0, 192000.0) ||
      !isIntegerInRange(bufferFrames, 16.0, 4096.0)) {
    return false;
  }
  return output_.prepare(
      static_cast<std::int32_t>(sampleRateHz),
      static_cast<std::int32_t>(bufferFrames));
}

bool NativeMusicMasterAudio::schedulePluck(
    jsi::Runtime& /*runtime*/,
    double startFrame,
    double frequencyHz,
    double gain,
    double pan,
    double seed) {
  constexpr double kMaxSafeInteger = 9007199254740991.0;
  constexpr double kMaxUint32 = 4294967295.0;
  if (!isIntegerInRange(startFrame, 0.0, kMaxSafeInteger) ||
      !std::isfinite(frequencyHz) ||
      !std::isfinite(gain) ||
      !std::isfinite(pan) ||
      !isIntegerInRange(seed, 0.0, kMaxUint32)) {
    return false;
  }

  return output_.schedulePluck(
      static_cast<std::uint64_t>(startFrame),
      static_cast<float>(frequencyHz),
      static_cast<float>(gain),
      static_cast<float>(pan),
      static_cast<std::uint32_t>(seed));
}

void NativeMusicMasterAudio::stop(jsi::Runtime& /*runtime*/) {
  output_.stop();
}

}  // namespace facebook::react
