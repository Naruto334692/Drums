#pragma once
#include "music_master/realtime_engine.hpp"
#include "music_master/realtime_synth.hpp"
#include <oboe/Oboe.h>
#include <oboe/LatencyTuner.h>
#include <array>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <memory>
namespace music_master::android_audio {
class OboeAudioOutput final : public oboe::AudioStreamDataCallback,
                              public oboe::AudioStreamErrorCallback {
 public:
  static constexpr std::int32_t kMaxCallbackFrames = 4096;
  OboeAudioOutput() = default;
  ~OboeAudioOutput() override;
  OboeAudioOutput(const OboeAudioOutput&) = delete;
  OboeAudioOutput& operator=(const OboeAudioOutput&) = delete;
  bool prepare(std::int32_t sampleRateHz, std::int32_t bufferFrames) noexcept;
  bool schedulePluck(std::uint64_t startFrame, float frequencyHz, float gain,
                     float pan, std::uint32_t seed, std::uint32_t voiceId) noexcept;
  bool schedulePluckRelease(std::uint64_t startFrame, std::uint32_t voiceId,
                            std::uint32_t releaseFrames) noexcept;
  bool canSchedulePlucks(std::size_t count) const noexcept;
  bool scheduleTone(std::uint64_t startFrame, std::uint32_t voiceId,
                    float frequencyHz, float gain, float pan,
                    audio::SynthWaveform waveform) noexcept;
  bool releaseTone(std::uint64_t startFrame, std::uint32_t voiceId) noexcept;
  void stop() noexcept;
  bool isRunning() const noexcept;
  std::int32_t sampleRateHz() const noexcept;
  std::int32_t bufferFrames() const noexcept;
  std::int32_t requestedBufferFrames() const noexcept;
  std::int32_t framesPerBurst() const noexcept;
  std::int32_t bufferCapacityFrames() const noexcept;
  bool bufferTunerAvailable() const noexcept;
  std::uint32_t activeVoiceCount() const noexcept;
  std::uint64_t currentFrame() const noexcept;
  // Lock-free callback-health counters. Values reset on the next prepare().
  std::uint32_t callbackCount() const noexcept;
  std::uint32_t processedFrames() const noexcept;
  std::uint32_t silenceFrames() const noexcept;
  std::uint32_t callbackFailureCount() const noexcept;
  std::uint32_t streamErrorCount() const noexcept;
  // Control-thread diagnostics; never call these from the realtime callback.
  double estimatedLatencyMs() noexcept;
  std::int32_t xRunCount() noexcept;
  oboe::DataCallbackResult onAudioReady(oboe::AudioStream*, void*,
                                        std::int32_t) noexcept override;
  void onErrorAfterClose(oboe::AudioStream*, oboe::Result) noexcept override;
 private:
  void tuneBufferFromCallback(oboe::AudioStream* audioStream) noexcept;
  std::shared_ptr<oboe::AudioStream> stream_;
  std::unique_ptr<oboe::LatencyTuner> latencyTuner_;
  std::unique_ptr<audio::RealtimePluckedStringEngine> engine_;
  std::unique_ptr<audio::RealtimeElectronicSynth> synth_;
  std::array<float, kMaxCallbackFrames> left_{};
  std::array<float, kMaxCallbackFrames> right_{};
  std::array<float, kMaxCallbackFrames> synthLeft_{};
  std::array<float, kMaxCallbackFrames> synthRight_{};
  std::atomic<bool> running_{false};
  std::atomic<std::int32_t> sampleRateHz_{0};
  std::atomic<std::int32_t> bufferFrames_{0};
  std::atomic<std::int32_t> requestedBufferFrames_{0};
  std::atomic<std::int32_t> framesPerBurst_{0};
  std::atomic<std::int32_t> bufferCapacityFrames_{0};
  std::atomic<bool> bufferTunerAvailable_{false};
  std::atomic<std::uint32_t> activeVoiceCount_{0};
  // 32-bit atomics are lock-free on supported Android ABIs; keep the Oboe
  // callback free from hidden libatomic locks on 32-bit ARM devices.
  static_assert(std::atomic<std::uint32_t>::is_always_lock_free,
                "Realtime audio counters must be lock-free");
  std::atomic<std::uint32_t> callbackCount_{0};
  std::atomic<std::uint32_t> processedFrames_{0};
  std::atomic<std::uint32_t> silenceFrames_{0};
  std::atomic<std::uint32_t> callbackFailureCount_{0};
  std::atomic<std::uint32_t> streamErrorCount_{0};
};
}  // namespace music_master::android_audio
