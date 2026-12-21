#pragma once

#include "music_master/audio_core.hpp"

#include <array>
#include <atomic>
#include <cstddef>
#include <cstdint>

namespace music_master::audio {

struct RealtimeEngineStats {
  std::uint32_t commandsStarted{0};
  std::uint32_t commandsRejected{0};
  std::uint32_t commandsReleased{0};
  std::uint32_t activeVoices{0};
};

/**
 * Sample-frame plucked-string engine intended for a native audio callback.
 *
 * Threading contract:
 * - schedulePluck() has exactly one producer thread.
 * - renderBlock() has exactly one audio-consumer thread.
 * - The command queue is SPSC and lock-free; rendering performs no heap
 *   allocation, mutex operation, logging, or JS/bridge call.
 *
 * Commands must be submitted in nondecreasing sample-frame order. Commands
 * added while a block is being rendered are consumed by the next block.
 */
class RealtimePluckedStringEngine final {
 public:
  static constexpr std::size_t kCommandCapacity = 64;

  explicit RealtimePluckedStringEngine(
      float sampleRate = 48000.0F,
      std::uint64_t startFrame = 0) noexcept;

  /** Queue a pluck at an absolute sample frame; false means invalid/full/late-order. */
  bool schedulePluck(
      std::uint64_t startFrame,
      float frequencyHz,
      float gain = 0.25F,
      float pan = 0.0F,
      std::uint32_t seed = 1,
      std::uint32_t voiceId = 0) noexcept;

  /** Schedule a sample-frame note-off with a short linear release. */
  bool schedulePluckRelease(
      std::uint64_t startFrame,
      std::uint32_t voiceId,
      std::uint32_t releaseFrames = 128) noexcept;

  /** True when the SPSC queue can accept this many commands without writing. */
  bool hasQueueCapacity(std::size_t commandCount) const noexcept;

  /** Render the next stereo block. Buffers are cleared before mixing. */
  bool renderBlock(
      std::size_t frameCount,
      float* outputLeft,
      float* outputRight,
      RealtimeEngineStats* stats = nullptr) noexcept;

  /** Last completed block boundary, safe to read from the control thread. */
  std::uint64_t currentFrame() const noexcept;

  bool isValid() const noexcept { return valid_; }

 private:
  enum class CommandType : std::uint8_t { Pluck, Release };

  struct PluckCommand {
    CommandType type{CommandType::Pluck};
    std::uint64_t startFrame{0};
    float frequencyHz{440.0F};
    float gain{0.25F};
    float pan{0.0F};
    std::uint32_t seed{1};
    std::uint32_t voiceId{0};
    std::uint32_t releaseFrames{0};
  };

  bool valid_{false};
  float sampleRate_{48000.0F};
  std::uint64_t nextFrame_{0};
  // Use 32-bit atomics for lock-free operation on 32-bit Android ABIs too.
  std::atomic<std::uint32_t> publishedFrameSequence_{0};
  std::atomic<std::uint32_t> publishedFrameLow_{0};
  std::atomic<std::uint32_t> publishedFrameHigh_{0};

  std::array<PluckCommand, kCommandCapacity> commands_{};
  std::atomic<std::uint32_t> writeIndex_{0};
  std::atomic<std::uint32_t> readIndex_{0};

  // Producer-thread-only state (see SPSC threading contract).
  bool hasScheduledFrame_{false};
  std::uint64_t lastScheduledFrame_{0};

  // Mutated only by renderBlock() on the audio thread.
  PluckedStringBank voices_{};
};

}  // namespace music_master::audio
