#pragma once

#include <cstddef>
#include <cstdint>
#include <array>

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
  float gain{0.25F};
  float pan{0.0F};
  float damping{0.996F};
  bool active{false};
};

bool startPluckedString(
    PluckedStringVoice& voice,
    float frequencyHz,
    float sampleRate,
    float gain = 0.25F,
    float pan = 0.0F,
    std::uint32_t seed = 1) noexcept;

/** Add a voice to existing stereo buffers; does not clear or allocate. */
bool renderPluckedString(
    PluckedStringVoice& voice,
    std::size_t frameCount,
    float* outputLeft,
    float* outputRight) noexcept;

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

}  // namespace music_master::audio
