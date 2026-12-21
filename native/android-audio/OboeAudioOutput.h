#pragma once
#include "music_master/realtime_engine.hpp"
#include "music_master/realtime_synth.hpp"
#include <oboe/Oboe.h>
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
  std::uint32_t activeVoiceCount() const noexcept;
  std::uint64_t currentFrame() const noexcept;
  // Control-thread diagnostics; never call these from the realtime callback.
  double estimatedLatencyMs() noexcept;
  std::int32_t xRunCount() noexcept;
  oboe::DataCallbackResult onAudioReady(oboe::AudioStream*, void*,
                                        std::int32_t) noexcept override;
  void onErrorAfterClose(oboe::AudioStream*, oboe::Result) noexcept override;
 private:
  static float softLimit(float sample) noexcept;
  std::shared_ptr<oboe::AudioStream> stream_;
  std::unique_ptr<audio::RealtimePluckedStringEngine> engine_;
  std::unique_ptr<audio::RealtimeElectronicSynth> synth_;
  std::array<float, kMaxCallbackFrames> left_{};
  std::array<float, kMaxCallbackFrames> right_{};
  std::array<float, kMaxCallbackFrames> synthLeft_{};
  std::array<float, kMaxCallbackFrames> synthRight_{};
  std::atomic<bool> running_{false};
  std::atomic<std::int32_t> sampleRateHz_{0};
  std::atomic<std::int32_t> bufferFrames_{0};
  std::atomic<std::uint32_t> activeVoiceCount_{0};
};
}  // namespace music_master::android_audio
