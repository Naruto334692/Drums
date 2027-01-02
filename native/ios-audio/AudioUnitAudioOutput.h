#pragma once
#include "../audio-core/include/music_master/realtime_engine.hpp"
#include "../audio-core/include/music_master/realtime_synth.hpp"
#include <AudioToolbox/AudioToolbox.h>
#include <array>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <memory>

namespace music_master::ios_audio {
class AudioUnitAudioOutput final {
 public:
  static constexpr std::int32_t kMaxCallbackFrames = 4096;
  AudioUnitAudioOutput();
  ~AudioUnitAudioOutput();
  AudioUnitAudioOutput(const AudioUnitAudioOutput&) = delete;
  AudioUnitAudioOutput& operator=(const AudioUnitAudioOutput&) = delete;
  bool prepare(std::int32_t sampleRateHz, std::int32_t bufferFrames) noexcept;
  bool schedulePluck(std::uint64_t frame,float frequency,float gain,float pan,std::uint32_t seed,std::uint32_t voiceId) noexcept;
  bool schedulePluckRelease(std::uint64_t frame,std::uint32_t voiceId,std::uint32_t releaseFrames) noexcept;
  bool canSchedulePlucks(std::size_t count) const noexcept;
  bool scheduleTone(std::uint64_t frame,std::uint32_t voiceId,float frequency,float gain,float pan,audio::SynthWaveform waveform) noexcept;
  bool releaseTone(std::uint64_t frame,std::uint32_t voiceId) noexcept;
  void stop() noexcept;
  bool isRunning() noexcept;
  std::int32_t sampleRateHz() const noexcept;
  std::int32_t bufferFrames() const noexcept;
  std::int32_t requestedBufferFrames() const noexcept;
  std::int32_t framesPerBurst() const noexcept;
  std::int32_t bufferCapacityFrames() const noexcept;
  bool bufferTunerAvailable() const noexcept;
  std::uint32_t activeVoiceCount() const noexcept;
  std::uint64_t currentFrame() const noexcept;
  std::uint32_t callbackCount() const noexcept;
  std::uint32_t processedFrames() const noexcept;
  std::uint32_t silenceFrames() const noexcept;
  std::uint32_t callbackFailureCount() const noexcept;
  std::uint32_t streamErrorCount() const noexcept;
  double estimatedLatencyMs() noexcept;
  std::int32_t xRunCount() noexcept;
 private:
  static OSStatus renderCallback(void* context,AudioUnitRenderActionFlags* flags,
      const AudioTimeStamp* timestamp,UInt32 bus,UInt32 frames,AudioBufferList* output) noexcept;
  OSStatus render(AudioBufferList* output,UInt32 frames) noexcept;
  struct SessionObservers;
  bool installSessionObservers() noexcept;
  std::unique_ptr<SessionObservers> sessionObservers_;
  AudioUnit unit_{nullptr};
  std::unique_ptr<audio::RealtimePluckedStringEngine> engine_;
  std::unique_ptr<audio::RealtimeElectronicSynth> synth_;
  std::array<float,kMaxCallbackFrames> left_{},right_{},synthLeft_{},synthRight_{};
  std::atomic<bool> running_{false};
  std::shared_ptr<std::atomic<bool>> sessionInvalidated_{std::make_shared<std::atomic<bool>>(false)};
  std::shared_ptr<std::atomic<bool>> sessionObserverArmed_{std::make_shared<std::atomic<bool>>(false)};
  std::atomic<std::int32_t> sampleRateHz_{0},bufferFrames_{0},requestedBufferFrames_{0};
  std::atomic<std::uint32_t> activeVoiceCount_{0},callbackCount_{0},processedFrames_{0},silenceFrames_{0},callbackFailureCount_{0},streamErrorCount_{0};
  double estimatedLatencyMs_{-1.0};
};
} // namespace music_master::ios_audio
