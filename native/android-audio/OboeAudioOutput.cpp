#include "OboeAudioOutput.h"
#include <algorithm>
namespace music_master::android_audio {
namespace {
constexpr std::int32_t kMinSampleRateHz = 8000;
constexpr std::int32_t kMaxSampleRateHz = 192000;
constexpr std::int32_t kMinBufferFrames = 16;
constexpr std::int32_t kMaxBufferFrames = OboeAudioOutput::kMaxCallbackFrames;
}
OboeAudioOutput::~OboeAudioOutput() { stop(); }
bool OboeAudioOutput::prepare(std::int32_t requestedSampleRateHz,
                              std::int32_t requestedBufferFrames) noexcept {
  stop();
  callbackCount_.store(0U, std::memory_order_relaxed);
  processedFrames_.store(0U, std::memory_order_relaxed);
  silenceFrames_.store(0U, std::memory_order_relaxed);
  callbackFailureCount_.store(0U, std::memory_order_relaxed);
  streamErrorCount_.store(0U, std::memory_order_relaxed);
  if (requestedSampleRateHz < kMinSampleRateHz ||
      requestedSampleRateHz > kMaxSampleRateHz ||
      requestedBufferFrames < kMinBufferFrames ||
      requestedBufferFrames > kMaxBufferFrames) return false;
  auto openWithMode = [this, requestedSampleRateHz](oboe::SharingMode mode) noexcept {
    oboe::AudioStreamBuilder builder;
    builder.setDirection(oboe::Direction::Output);
    builder.setFormat(oboe::AudioFormat::Float);
    builder.setChannelCount(oboe::ChannelCount::Stereo);
    builder.setSampleRate(requestedSampleRateHz);
    builder.setPerformanceMode(oboe::PerformanceMode::LowLatency);
    builder.setSharingMode(mode);
    builder.setUsage(oboe::Usage::Game);
    builder.setDataCallback(this);
    builder.setErrorCallback(this);
    return builder.openStream(stream_);
  };
  oboe::Result result = openWithMode(oboe::SharingMode::Exclusive);
  if (result != oboe::Result::OK) {
    stream_.reset();
    result = openWithMode(oboe::SharingMode::Shared);
  }
  if (result != oboe::Result::OK || !stream_) {
    stream_.reset();
    return false;
  }
  const std::int32_t actualRate = stream_->getSampleRate();
  if (actualRate < kMinSampleRateHz || actualRate > kMaxSampleRateHz) {
    (void)stream_->close();
    stream_.reset();
    return false;
  }
  engine_ = std::make_unique<audio::RealtimePluckedStringEngine>(static_cast<float>(actualRate));
  synth_ = std::make_unique<audio::RealtimeElectronicSynth>(static_cast<float>(actualRate));
  if (!engine_->isValid() || !synth_->isValid()) {
    (void)stream_->close();
    stream_.reset();
    engine_.reset();
    synth_.reset();
    return false;
  }
  const std::int32_t burst = stream_->getFramesPerBurst();
  std::int32_t target = std::max(requestedBufferFrames,
      burst > 0 ? burst * 2 : requestedBufferFrames);
  const std::int32_t capacity = stream_->getBufferCapacityInFrames();
  if (capacity > 0) target = std::min(target, capacity);
  if (target > 0) (void)stream_->setBufferSizeInFrames(target);
  const std::int32_t minTunableBuffer = burst > 0 && burst <= capacity / 2
      ? burst * 2 : 0;
  if (stream_->getAudioApi() == oboe::AudioApi::AAudio &&
      stream_->isXRunCountSupported() && capacity > 0 &&
      minTunableBuffer > 0) {
    latencyTuner_ = std::make_unique<oboe::LatencyTuner>(*stream_, capacity);
  }
  bufferTunerAvailable_.store(latencyTuner_ != nullptr, std::memory_order_release);
  result = stream_->requestStart();
  if (result != oboe::Result::OK) {
    (void)stream_->close();
    stream_.reset();
    latencyTuner_.reset();
    bufferTunerAvailable_.store(false, std::memory_order_release);
    engine_.reset();
    synth_.reset();
    return false;
  }
  sampleRateHz_.store(actualRate, std::memory_order_release);
  bufferFrames_.store(stream_->getBufferSizeInFrames(), std::memory_order_release);
  requestedBufferFrames_.store(requestedBufferFrames, std::memory_order_release);
  framesPerBurst_.store(std::max(0, burst), std::memory_order_release);
  bufferCapacityFrames_.store(std::max(0, capacity), std::memory_order_release);
  activeVoiceCount_.store(0U, std::memory_order_release);
  running_.store(true, std::memory_order_release);
  return true;
}
bool OboeAudioOutput::schedulePluck(std::uint64_t frame,float frequency,float gain,
    float pan,std::uint32_t seed,std::uint32_t voiceId) noexcept {
  return running_.load(std::memory_order_acquire) && engine_ &&
      engine_->schedulePluck(frame,frequency,gain,pan,seed,voiceId);
}
bool OboeAudioOutput::schedulePluckRelease(std::uint64_t frame,std::uint32_t voiceId,
    std::uint32_t releaseFrames) noexcept {
  return running_.load(std::memory_order_acquire) && engine_ &&
      engine_->schedulePluckRelease(frame,voiceId,releaseFrames);
}
bool OboeAudioOutput::canSchedulePlucks(std::size_t count) const noexcept {
  return running_.load(std::memory_order_acquire) && engine_ &&
      engine_->hasQueueCapacity(count);
}
bool OboeAudioOutput::scheduleTone(std::uint64_t frame,std::uint32_t voiceId,
    float frequency,float gain,float pan,audio::SynthWaveform waveform) noexcept {
  return running_.load(std::memory_order_acquire) && synth_ &&
      synth_->scheduleNoteOn(frame,voiceId,frequency,gain,pan,waveform);
}
bool OboeAudioOutput::releaseTone(std::uint64_t frame,std::uint32_t voiceId) noexcept {
  return running_.load(std::memory_order_acquire) && synth_ &&
      synth_->scheduleNoteOff(frame,voiceId);
}
void OboeAudioOutput::stop() noexcept {
  running_.store(false,std::memory_order_release);
  if (stream_) {
    (void)stream_->requestStop();
    (void)stream_->close();
    stream_.reset();
  }
  latencyTuner_.reset();
  bufferTunerAvailable_.store(false, std::memory_order_release);
  engine_.reset();
  synth_.reset();
  sampleRateHz_.store(0,std::memory_order_release);
  bufferFrames_.store(0,std::memory_order_release);
  requestedBufferFrames_.store(0,std::memory_order_release);
  framesPerBurst_.store(0,std::memory_order_release);
  bufferCapacityFrames_.store(0,std::memory_order_release);
  activeVoiceCount_.store(0U,std::memory_order_release);
}
bool OboeAudioOutput::isRunning() const noexcept { return running_.load(std::memory_order_acquire); }
std::int32_t OboeAudioOutput::sampleRateHz() const noexcept { return sampleRateHz_.load(std::memory_order_acquire); }
std::int32_t OboeAudioOutput::bufferFrames() const noexcept { return bufferFrames_.load(std::memory_order_acquire); }
std::int32_t OboeAudioOutput::requestedBufferFrames() const noexcept { return requestedBufferFrames_.load(std::memory_order_acquire); }
std::int32_t OboeAudioOutput::framesPerBurst() const noexcept { return framesPerBurst_.load(std::memory_order_acquire); }
std::int32_t OboeAudioOutput::bufferCapacityFrames() const noexcept { return bufferCapacityFrames_.load(std::memory_order_acquire); }
bool OboeAudioOutput::bufferTunerAvailable() const noexcept { return bufferTunerAvailable_.load(std::memory_order_acquire); }
std::uint32_t OboeAudioOutput::activeVoiceCount() const noexcept { return activeVoiceCount_.load(std::memory_order_acquire); }
std::uint64_t OboeAudioOutput::currentFrame() const noexcept { return engine_ ? engine_->currentFrame() : 0U; }
std::uint32_t OboeAudioOutput::callbackCount() const noexcept { return callbackCount_.load(std::memory_order_relaxed); }
std::uint32_t OboeAudioOutput::processedFrames() const noexcept { return processedFrames_.load(std::memory_order_relaxed); }
std::uint32_t OboeAudioOutput::silenceFrames() const noexcept { return silenceFrames_.load(std::memory_order_relaxed); }
std::uint32_t OboeAudioOutput::callbackFailureCount() const noexcept { return callbackFailureCount_.load(std::memory_order_relaxed); }
std::uint32_t OboeAudioOutput::streamErrorCount() const noexcept { return streamErrorCount_.load(std::memory_order_relaxed); }
double OboeAudioOutput::estimatedLatencyMs() noexcept {
  if (!stream_ || !running_.load(std::memory_order_acquire)) return -1.0;
  const auto estimate = stream_->calculateLatencyMillis();
  if (!estimate) return -1.0;
  const double value = estimate.value();
  return std::isfinite(value) && value >= 0.0 ? value : -1.0;
}
std::int32_t OboeAudioOutput::xRunCount() noexcept {
  if (!stream_ || !stream_->isXRunCountSupported()) return -1;
  const auto count = stream_->getXRunCount();
  return count ? count.value() : -1;
}
void OboeAudioOutput::tuneBufferFromCallback(oboe::AudioStream* audioStream) noexcept {
  // Oboe's LatencyTuner is specifically designed to run at the end of a data
  // callback. It only adjusts the app-side output buffer in response to xruns.
  // It is created before requestStart() and destroyed only after stream close.
  if (!latencyTuner_ || !audioStream) return;
  (void)latencyTuner_->tune();
  const std::int32_t actual = audioStream->getBufferSizeInFrames();
  if (actual > 0) bufferFrames_.store(actual, std::memory_order_release);
}
oboe::DataCallbackResult OboeAudioOutput::onAudioReady(oboe::AudioStream* audioStream,void* audioData,
    std::int32_t numFrames) noexcept {
  callbackCount_.fetch_add(1U, std::memory_order_relaxed);
  if (!audioData || numFrames <= 0) {
    callbackFailureCount_.fetch_add(1U, std::memory_order_relaxed);
    tuneBufferFromCallback(audioStream);
    return oboe::DataCallbackResult::Continue;
  }
  auto* output=static_cast<float*>(audioData);
  const auto silence=[this,output,numFrames]() noexcept {
    std::fill_n(output,static_cast<std::size_t>(numFrames)*2U,0.0F);
    silenceFrames_.fetch_add(static_cast<std::uint32_t>(numFrames), std::memory_order_relaxed);
    callbackFailureCount_.fetch_add(1U, std::memory_order_relaxed);
    activeVoiceCount_.store(0U, std::memory_order_release);
  };
  if (!engine_ || !synth_ || numFrames > kMaxCallbackFrames) {
    silence();
    tuneBufferFromCallback(audioStream);
    return oboe::DataCallbackResult::Continue;
  }
  const auto frames=static_cast<std::size_t>(numFrames);
  audio::RealtimeEngineStats stringStats{};
  audio::RealtimeSynthStats synthStats{};
  if (!engine_->renderBlock(frames,left_.data(),right_.data(),&stringStats) ||
      !synth_->renderBlock(frames,synthLeft_.data(),synthRight_.data(),&synthStats)) {
    silence();
    tuneBufferFromCallback(audioStream);
    return oboe::DataCallbackResult::Continue;
  }
  if (!audio::mixStereoWithSoftLimit(
          left_.data(), right_.data(), synthLeft_.data(), synthRight_.data(),
          frames, output)) {
    silence();
    tuneBufferFromCallback(audioStream);
    return oboe::DataCallbackResult::Continue;
  }
  activeVoiceCount_.store(stringStats.activeVoices+synthStats.activeVoices,
                          std::memory_order_release);
  processedFrames_.fetch_add(static_cast<std::uint32_t>(numFrames), std::memory_order_relaxed);
  tuneBufferFromCallback(audioStream);
  return oboe::DataCallbackResult::Continue;
}
void OboeAudioOutput::onErrorAfterClose(oboe::AudioStream*,oboe::Result) noexcept {
  streamErrorCount_.fetch_add(1U, std::memory_order_relaxed);
  activeVoiceCount_.store(0U, std::memory_order_release);
  running_.store(false,std::memory_order_release);
  bufferTunerAvailable_.store(false, std::memory_order_release);
}
}  // namespace music_master::android_audio
