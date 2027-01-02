#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <cmath>

namespace music_master::audio {

enum class Waveform : std::uint8_t {
  Sine = 0,
};

/** A note event whose timing is expressed in absolute sample frames. */
struct NoteEvent {
  std::uint64_t startFrame{0};
  std::uint64_t durationFrames{0};
  float frequencyHz{440.0F};
  float gain{0.25F};
  float pan{0.0F};
  std::uint32_t attackFrames{64};
  std::uint32_t releaseFrames{128};
  Waveform waveform{Waveform::Sine};
};

/**
 * Caller-owned Karplus-Strong plucked-string voice. Fixed storage keeps the
 * render callback allocation-free. Reinitialize before reusing a voice.
 */
struct PluckedStringVoice {
  static constexpr std::size_t kMaxDelayFrames = 8192;
  std::array<float, kMaxDelayFrames> delay{};
  std::uint32_t delayLength{0};
  std::uint32_t writeIndex{0};
  std::uint32_t quietFrames{0};
  std::uint32_t voiceId{0};
  std::uint32_t releaseFramesTotal{0};
  std::uint32_t releaseFramesRemaining{0};
  float gain{0.25F};
  float pan{0.0F};
  float damping{0.996F};
  bool active{false};
};

/**
 * Fixed-capacity polyphonic bank. Storage is owned by the caller and all
 * trigger/render operations avoid heap allocation. When all slots are busy,
 * the oldest voice is replaced.
 */
struct PluckedStringBank {
  static constexpr std::size_t kVoiceCount = 16;
  std::array<PluckedStringVoice, kVoiceCount> voices{};
  std::array<std::uint64_t, kVoiceCount> ages{};
  std::uint64_t nextAge{1};
};

struct PluckedStringBankStats {
  std::uint32_t renderedVoices{0};
  std::uint32_t activeVoices{0};
};

/**
 * Initialize a plucked-string voice. Invalid arguments leave an existing
 * voice unchanged. Frequency range: 20..2000 Hz.
 */
bool startPluckedString(
    PluckedStringVoice& voice,
    float frequencyHz,
    float sampleRate,
    float gain = 0.25F,
    float pan = 0.0F,
    std::uint32_t seed = 1) noexcept;

/** Add one voice to existing stereo buffers; does not clear or allocate. */
bool renderPluckedString(
    PluckedStringVoice& voice,
    std::size_t frameCount,
    float* outputLeft,
    float* outputRight) noexcept;

/** Trigger a voice in the fixed 16-slot bank, stealing the oldest if needed. */
bool triggerPluckedString(
    PluckedStringBank& bank,
    float frequencyHz,
    float sampleRate,
    float gain = 0.25F,
    float pan = 0.0F,
    std::uint32_t seed = 1,
    std::uint32_t voiceId = 0) noexcept;

/** Start a click-free linear release for a matching active pluck voice. */
bool releasePluckedStringVoice(
    PluckedStringBank& bank,
    std::uint32_t voiceId,
    std::uint32_t releaseFrames) noexcept;

/** Mix all active voices into existing buffers without clearing or allocating. */
bool renderPluckedStringBank(
    PluckedStringBank& bank,
    std::size_t frameCount,
    float* outputLeft,
    float* outputRight,
    PluckedStringBankStats* stats = nullptr) noexcept;

struct RenderStats {
  std::uint32_t renderedEvents{0};
  std::uint32_t skippedEvents{0};
};

/**
 * Render one stereo block into caller-owned buffers.
 *
 * - Event positions are absolute frames, not wall-clock milliseconds.
 * - The function allocates no memory and never clips the summed mix.
 * - Re-rendering adjacent blocks gives a continuous phase because oscillator
 *   phase is derived from the absolute event position.
 * - Invalid individual events are skipped and counted; invalid block arguments
 *   return false.
 */
bool renderStereo(
    const NoteEvent* events,
    std::size_t eventCount,
    std::uint64_t blockStartFrame,
    std::size_t frameCount,
    float sampleRate,
    float* outputLeft,
    float* outputRight,
    RenderStats* stats = nullptr) noexcept;


/**
 * Apply the shared bounded soft-limiter used by both native audio backends.
 * This is inline so the realtime path adds no allocation or cross-library call.
 */
inline float softLimitSample(float sample) noexcept {
  if (!std::isfinite(sample)) return 0.0F;
  const float magnitude = std::abs(sample);
  if (magnitude >= 3.0F) return std::copysign(1.0F, sample);
  const float squared = sample * sample;
  return sample * (27.0F + squared) / (27.0F + 9.0F * squared);
}

/**
 * Sum two stereo float buffers and write an interleaved, soft-limited result.
 * Inputs remain untouched; invalid pointers and size-overflow are rejected.
 */
inline bool mixStereoWithSoftLimit(
    const float* leftA,
    const float* rightA,
    const float* leftB,
    const float* rightB,
    std::size_t frameCount,
    float* interleavedOutput) noexcept {
  if (frameCount == 0) return true;
  if (!leftA || !rightA || !leftB || !rightB || !interleavedOutput ||
      frameCount > (static_cast<std::size_t>(-1) / 2U)) {
    return false;
  }
  for (std::size_t frame = 0; frame < frameCount; ++frame) {
    interleavedOutput[frame * 2U] = softLimitSample(leftA[frame] + leftB[frame]);
    interleavedOutput[frame * 2U + 1U] = softLimitSample(rightA[frame] + rightB[frame]);
  }
  return true;
}

}  // namespace music_master::audio
