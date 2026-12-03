#include "music_master/audio_core.hpp"

#include <algorithm>
#include <cmath>
#include <limits>

namespace music_master::audio {
namespace {

constexpr double kPi = 3.1415926535897932384626433832795;
constexpr double kTwoPi = 2.0 * kPi;
constexpr float kMinSampleRate = 8000.0F;
constexpr float kMaxSampleRate = 192000.0F;
constexpr float kMaxGain = 2.0F;

bool validEvent(const NoteEvent& event, float sampleRate) noexcept {
  if (event.durationFrames == 0 ||
      event.durationFrames > std::numeric_limits<std::uint64_t>::max() - event.startFrame) {
    return false;
  }
  if (!std::isfinite(event.frequencyHz) || event.frequencyHz <= 0.0F ||
      event.frequencyHz >= sampleRate * 0.5F) {
    return false;
  }
  if (!std::isfinite(event.gain) || event.gain < 0.0F || event.gain > kMaxGain) {
    return false;
  }
  if (!std::isfinite(event.pan) || event.pan < -1.0F || event.pan > 1.0F) {
    return false;
  }
  return event.waveform == Waveform::Sine;
}

float envelope(const NoteEvent& event, std::uint64_t localFrame) noexcept {
  const std::uint64_t lastFrame = event.durationFrames - 1;
  double attack = 1.0;
  if (event.attackFrames > 0) {
    attack = std::min(1.0, static_cast<double>(localFrame) / event.attackFrames);
  }

  double release = 1.0;
  const std::uint64_t remainingFrames = event.durationFrames - localFrame;
  if (event.releaseFrames > 0 && remainingFrames <= event.releaseFrames) {
    const std::uint64_t remaining = lastFrame - localFrame;
    release = std::min(1.0, static_cast<double>(remaining) / event.releaseFrames);
  }
  return static_cast<float>(std::min(attack, release));
}

}  // namespace

bool renderStereo(
    const NoteEvent* events,
    std::size_t eventCount,
    std::uint64_t blockStartFrame,
    std::size_t frameCount,
    float sampleRate,
    float* outputLeft,
    float* outputRight,
    RenderStats* stats) noexcept {
  if (outputLeft == nullptr || outputRight == nullptr ||
      (eventCount > 0 && events == nullptr) ||
      !std::isfinite(sampleRate) || sampleRate < kMinSampleRate || sampleRate > kMaxSampleRate ||
      frameCount > std::numeric_limits<std::uint64_t>::max() - blockStartFrame) {
    return false;
  }

  if (stats != nullptr) {
    *stats = {};
  }
  std::fill_n(outputLeft, frameCount, 0.0F);
  std::fill_n(outputRight, frameCount, 0.0F);
  if (frameCount == 0 || eventCount == 0) {
    return true;
  }

  const std::uint64_t blockEndFrame = blockStartFrame + frameCount;
  RenderStats result{};

  for (std::size_t eventIndex = 0; eventIndex < eventCount; ++eventIndex) {
    const NoteEvent& event = events[eventIndex];
    if (!validEvent(event, sampleRate)) {
      ++result.skippedEvents;
      continue;
    }

    const std::uint64_t eventEndFrame = event.startFrame + event.durationFrames;
    const std::uint64_t overlapStart = std::max(blockStartFrame, event.startFrame);
    const std::uint64_t overlapEnd = std::min(blockEndFrame, eventEndFrame);
    if (overlapStart >= overlapEnd) {
      continue;
    }

    const std::uint64_t localStart = overlapStart - event.startFrame;
    const std::size_t outputOffset = static_cast<std::size_t>(overlapStart - blockStartFrame);
    const std::size_t overlapFrames = static_cast<std::size_t>(overlapEnd - overlapStart);

    const double panAngle = (static_cast<double>(event.pan) + 1.0) * kPi * 0.25;
    const float leftPan = static_cast<float>(std::cos(panAngle));
    const float rightPan = static_cast<float>(std::sin(panAngle));
    const double phaseStep = kTwoPi * static_cast<double>(event.frequencyHz) / sampleRate;
    double phase = std::fmod(phaseStep * static_cast<double>(localStart), kTwoPi);
    double sinePhase = std::sin(phase);
    double cosinePhase = std::cos(phase);
    const double stepSine = std::sin(phaseStep);
    const double stepCosine = std::cos(phaseStep);

    for (std::size_t frame = 0; frame < overlapFrames; ++frame) {
      const std::uint64_t localFrame = localStart + frame;
      const float shaped = envelope(event, localFrame) * event.gain;
      const float sample = static_cast<float>(sinePhase) * shaped;
      const std::size_t outputFrame = outputOffset + frame;
      outputLeft[outputFrame] += sample * leftPan;
      outputRight[outputFrame] += sample * rightPan;

      const double nextSine = sinePhase * stepCosine + cosinePhase * stepSine;
      const double nextCosine = cosinePhase * stepCosine - sinePhase * stepSine;
      sinePhase = nextSine;
      cosinePhase = nextCosine;

      // Bound recurrence drift without changing absolute phase between blocks.
      if ((frame & 127U) == 127U) {
        const double magnitude = std::hypot(sinePhase, cosinePhase);
        if (magnitude > 0.0) {
          sinePhase /= magnitude;
          cosinePhase /= magnitude;
        }
      }
    }
    ++result.renderedEvents;
  }

  if (stats != nullptr) {
    *stats = result;
  }
  return true;
}

}  // namespace music_master::audio
