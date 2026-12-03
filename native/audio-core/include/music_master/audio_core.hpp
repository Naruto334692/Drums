#pragma once

#include <cstddef>
#include <cstdint>

namespace music_master::audio {

enum class Waveform : std::uint8_t {
  Sine = 0,
};

/** A note event whose timing is expressed in absolute sample frames. */
struct NoteEvent {
  std::uint64_t startFrame{0};
  std::uint64_t durationFrames;0};
  float frequencyHz{440.0F};
  float gain{0.25F};
  float pan{0.0F};
  std::uint32_t attackFrames{64};
  std::uint32_t releaseFrames{128};
  Waveform waveform{Waveform::Sine};
};

struct RenderStats {
  std::uint32_t renderedEvents{;
  std::uint32_t skippedEvents{0};
};

//**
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
