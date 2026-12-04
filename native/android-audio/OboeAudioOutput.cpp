#include "OboeAudioOutput.h"

#include <algorithm>
#include <cmath>
#include <limits>

namespace music_master::android_audio {
namespace {

constexpr std::int32_t kMinSampleRateHz = 8000;
constexpr std::int32_t kMaxSampleRateHz = 192000;
constexpr std::int32_t kMinBufferFrames = 16;
constexpr std::int32_t kMaxBufferFrames = OboeAudioOutput::kMaxCallbackFrames;

}  // namespace

OboeAudioOutput::~OboeAudioOutput() {
  stop();
}

bool OboeAudioOutput::prepare(
    std::int32_t requestedSampleRateHz,
    std::int32_t requestedBufferFrames) noexcept {
  stop();

  if (requestedSampleRateHz < kMinSampleRateHz ||
      requestedSampleRateHz > kMaxSampleRateHz ||
      requestedBufferFrames < kMinBufferFrames ||
      requestedBufferFrames > kMaxBufferFrames) {
    return false;
  }

  auto openWithMode = [this, requestedSampleRateHz](
                          oboe::SharingMode sharingMode) noexcept {
    oboe::AudioStreamBuilder builder;
    builder.setDirection(oboe::Direction::Output);
    builder.setFormat(oboe::AudioFormat::Float);
    builder.setChannelCount(oboe::ChannelCount::Stereo);
    builder.setSampleRate(requestedSampleRateHz);
    builder.setPerformanceMode(oboe::PerformanceMode::LowLatency);
    builder.setSharingMode(sharingMode);
    builder.setUsage(oboe::Usage::Media);
    builder.setDataCallback(this);
    builder.setErrorCallback(this);
    return builder.openStream(stream_);
  };

  // Exclusive MMAP can be unavailable (for example, when another app owns a
  // stream). Retry in shared mode instead of failing playback completely.
  oboe::Result result = openWithMode(oboe::SharingMode::Exclusive);
  if (result != oboe::Result::OK) {
    stream_.reset();
    result = openWithMode(oboe::SharingMode::Shared);
  }
  if (result != oboe::Result::OK || !stream_) {
    stream_.reset();
    return false;
  }

  const std::int32_t actualSampleRate = stream_->getSampleRate();
  if (actualSampleRate < kMinSampleRateHz || actualSampleRate > kMaxSampleRateHz) {
    stream_->close();
    stream_.reset();
    return false;
  }

  engine_ = std::make_unique<audio::RealtimePluckedStringEngine>(
      static_cast<float>(actualSampleRate));
  if (!engine_->isValid()) {
    stream_->close();
    stream_.reset();
    engine_.reset();
    return false;
  }

  const std::int32_t capacity = stream_->getBufferCapacityInFrames();
  const std::int32_t targetBuffer = capacity > 0
      ? std::min(requestedBufferFrames, capacity)
      : requestedBufferFrames;
  if (targetBuffer > 0) {
    (void)stream_->setBufferSizeInFrames(targetBuffer);
  }

  result = stream_->requestStart();
  if (result != oboe::Result::OK) {
    stream_->close();
    stream_.reset();
    engine_.reset();
    return false;
  }

  sampleRateHz_.store(actualSampleRate, std::memory_order_release);
  bufferFrames_.store(stream_->getBufferSizeInFrames(), std::memory_order_release);
  activeVoiceCount_.store(0U, std::memory_order_release);
  running_.store(true, std::memory_order_release);
  return true;
}

bool OboeAudioOutput::schedulePluck(
    std::uint64_t startFrame,
    float frequencyHz,
    float gain,
    float pan,
    std::uint32_t seed) noexcept {
  if (!running_.load(std::memory_order_acquire) || !engine_) {
    return false;
  }
  return engine_->schedulePluck(startFrame, frequencyHz, gain, pan, seed);
}

void OboeAudioOutput::stop() noexcept {
  running_.store(false, std::memory_order_release);
  if (stream_) {
    (void)stream_->requestStop();
    (void)stream_->close();
    stream_.reset();
  }
  // Closing the stream joins its callback before the engine storage is freed.
  engine_.reset();
  sampleRateHz_.store(0, std::memory_order_release);
  bufferFrames_.store(0, std::memory_order_release);
  activeVoiceCount_.store(0U, std::memory_order_release);
}

bool OboeAudioOutput::isRunning() const noexcept {
  return running_.load(std::memory_order_acquire);
}

std::int32_t OboeAudioOutput::sampleRateHz() const noexcept {
  return sampleRateHz_.load(std::memory_order_acquire);
}

std::int32_t OboeAudioOutput::bufferFrames() const noexcept {
  return bufferFrames_.load(std::memory_order_acquire);
}

std::uint32_t OboeAudioOutput::activeVoiceCount() const noexcept {
  return activeVoiceCount_.load(std::memory_order_acquire);
}

std::uint64_t OboeAudioOutput::currentFrame() const noexcept {
  return engine_ ? engine_->currentFrame() : 0U;
}

oboe::DataCallbackResult OboeAudioOutput::onAudioReady(
    oboe::AudioStream* /*stream*/,
    void* audioData,
    std::int32_t numFrames) noexcept {
  if (audioData == nullptr || numFrames <= 0) {
    return oboe::DataCallbackResult::Continue;
  }

  auto* output = static_cast<float*>(audioData);
  const auto silence = [output, numFrames]() noexcept {
    std::fill_n(output, static_cast<std::size_t>(numFrames) * 2U, 0.0F);
  };

  if (!engine_ || numFrames > kMaxCallbackFrames) {
    silence();
    return oboe::DataCallbackResult::Continue;
  }

  audio::RealtimeEngineStats stats{};
  if (!engine_->renderBlock(
          static_cast<std::size_t>(numFrames),
          left_.data(), right_.data(), &stats)) {
    silence();
    return oboe::DataCallbackResult::Continue;
  }

  for (std::int32_t frame = 0; frame < numFrames; ++frame) {
    const std::size_t index = static_cast<std::size_t>(frame);
    output[index * 2U] = softLimit(left_[index]);
    output[index * 2U + 1U] = softLimit(right_[index]);
  }
  activeVoiceCount_.store(stats.activeVoices, std::memory_order_release);
  return oboe::DataCallbackResult::Continue;
}

void OboeAudioOutput::onErrorAfterClose(
    oboe::AudioStream* /*stream*/,
    oboe::Result /*error*/) noexcept {
  running_.store(false, std::memory_order_release);
}

float OboeAudioOutput::softLimit(float sample) noexcept {
  if (!std::isfinite(sample)) {
    return 0.0F;
  }
  const float magnitude = std::abs(sample);
  if (magnitude >= 3.0F) {
    return std::copysign(1.0F, sample);
  }
  const float squared = sample * sample;
  return sample * (27.0F + squared) / (27.0F + 9.0F * squared);
}

}  // namespace music_master::android_audio
