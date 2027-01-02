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
constexpr float kVoiceSilenceThreshold = 1.0e-5F;
constexpr double kDefaultStringDecaySeconds = 2.0;
constexpr double kDecayTargetAmplitude = 0.001;

bool validPluckedStringParameters(
    float frequencyHz,
    float sampleRate,
    float gain,
    float pan,
    std::uint32_t& delayLength) noexcept {
  if (!std::isfinite(frequencyHz) || !std::isfinite(sampleRate) ||
      !std::isfinite(gain) || !std::isfinite(pan) ||
      sampleRate < kMinSampleRate || sampleRate > kMaxSampleRate ||
      frequencyHz < 20.0F || frequencyHz > 2000.0F ||
      frequencyHz >= sampleRate * 0.5F || gain < 0.0F || gain > kMaxGain ||
      pan < -1.0F || pan > 1.0F) {
    return false;
  }

  const auto requestedDelay = static_cast<std::uint32_t>(
      std::lround(static_cast<double>(sampleRate) / frequencyHz));
  if (requestedDelay < 2 || requestedDelay > PluckedStringVoice::kMaxDelayFrames) {
    return false;
  }
  delayLength = requestedDelay;
  return true;
}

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

float softLimit(float sample) noexcept {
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

}  // namespace

bool mixStereoWithSoftLimit(
    const float* firstLeft,
    const float* firstRight,
    const float* secondLeft,
    const float* secondRight,
    std::size_t frameCount,
    float* interleavedOutput) noexcept {
  if (interleavedOutput == nullptr ||
      frameCount > std::numeric_limits<std::size_t>::max() / 2U ||
      (frameCount > 0U && (firstLeft == nullptr || firstRight == nullptr ||
                           secondLeft == nullptr || secondRight == nullptr))) {
    return false;
  }

  for (std::size_t frame = 0; frame < frameCount; ++frame) {
    interleavedOutput[frame * 2U] = softLimit(firstLeft[frame] + secondLeft[frame]);
    interleavedOutput[frame * 2U + 1U] = softLimit(firstRight[frame] + secondRight[frame]);
  }
  return true;
}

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

bool startPluckedString(
    PluckedStringVoice& voice,
    float frequencyHz,
    float sampleRate,
    float gain,
    float pan,
    std::uint32_t seed) noexcept {
  std::uint32_t requestedDelay = 0;
  if (!validPluckedStringParameters(frequencyHz, sampleRate, gain, pan, requestedDelay)) {
    return false;
  }

  voice.active = false;
  voice.delayLength = requestedDelay;
  voice.writeIndex = 0;
  voice.quietFrames = 0;
  voice.voiceId = 0;
  voice.releaseFramesTotal = 0;
  voice.releaseFramesRemaining = 0;
  voice.gain = gain;
  voice.pan = pan;
  // Keep the -60 dB decay time approximately constant across pitches.
  // The integer delay changes the actual loop frequency slightly, so calibrate
  // feedback against the effective (sampleRate / delayLength) pitch.
  const double effectiveFrequency =
      static_cast<double>(sampleRate) / static_cast<double>(requestedDelay);
  voice.damping = static_cast<float>(std::pow(
      kDecayTargetAmplitude,
      1.0 / (kDefaultStringDecaySeconds * effectiveFrequency)));
  std::uint32_t randomState = seed == 0 ? 1U : seed;
  for (std::uint32_t i = 0; i < voice.delayLength; ++i) {
    randomState = randomState * 1664525U + 1013904223U;
    const float noise = static_cast<float>((randomState >> 8U) & 0xFFFFU) / 32767.5F - 1.0F;
    // A soft triangular excitation avoids an excessively bright initial click.
    const float position = static_cast<float>(i) / static_cast<float>(voice.delayLength);
    const float shape = 0.65F + 0.35F * (1.0F - std::abs(2.0F * position - 1.0F));
    voice.delay[i] = noise * shape * 0.5F;
  }
  voice.active = true;
  return true;
}

bool renderPluckedString(
    PluckedStringVoice& voice,
    std::size_t frameCount,
    float* outputLeft,
    float* outputRight) noexcept {
  if (outputLeft == nullptr || outputRight == nullptr) return false;
  if (!voice.active || voice.delayLength < 2 ||
      voice.delayLength > PluckedStringVoice::kMaxDelayFrames ||
      voice.writeIndex >= voice.delayLength) return false;

  const double panAngle = (static_cast<double>(voice.pan) + 1.0) * kPi * 0.25;
  const float leftPan = static_cast<float>(std::cos(panAngle));
  const float rightPan = static_cast<float>(std::sin(panAngle));
  for (std::size_t frame = 0; frame < frameCount; ++frame) {
    const std::uint32_t current = voice.writeIndex;
    const std::uint32_t next = (current + 1U) % voice.delayLength;
    const float sample = voice.delay[current];
    const float averaged = 0.5F * (sample + voice.delay[next]);
    const float releaseGain = voice.releaseFramesRemaining > 0U
        ? static_cast<float>(voice.releaseFramesRemaining) /
              static_cast<float>(voice.releaseFramesTotal)
        : 1.0F;
    voice.delay[current] = averaged * voice.damping;
    voice.writeIndex = next;
    outputLeft[frame] += sample * voice.gain * releaseGain * leftPan;
    outputRight[frame] += sample * voice.gain * releaseGain * rightPan;

    if (voice.releaseFramesRemaining > 0U) {
      --voice.releaseFramesRemaining;
      if (voice.releaseFramesRemaining == 0U) {
        voice.active = false;
        break;
      }
    }

    if (std::abs(voice.delay[current]) < kVoiceSilenceThreshold) {
      if (voice.quietFrames < voice.delayLength) {
        ++voice.quietFrames;
      }
    } else {
      voice.quietFrames = 0;
    }
    if (voice.quietFrames >= voice.delayLength) {
      voice.active = false;
      break;
    }
  }
  return true;
}

bool triggerPluckedString(
    PluckedStringBank& bank,
    float frequencyHz,
    float sampleRate,
    float gain,
    float pan,
    std::uint32_t seed,
    std::uint32_t voiceId) noexcept {
  std::size_t selected = PluckedStringBank::kVoiceCount;
  std::uint64_t oldestAge = std::numeric_limits<std::uint64_t>::max();

  for (std::size_t i = 0; i < PluckedStringBank::kVoiceCount; ++i) {
    if (!bank.voices[i].active) {
      selected = i;
      break;
    }
    if (bank.ages[i] < oldestAge) {
      oldestAge = bank.ages[i];
      selected = i;
    }
  }

  if (selected >= PluckedStringBank::kVoiceCount ||
      !startPluckedString(bank.voices[selected], frequencyHz, sampleRate, gain, pan, seed)) {
    return false;
  }

  bank.voices[selected].voiceId = voiceId;
  bank.ages[selected] = bank.nextAge;
  if (bank.nextAge < std::numeric_limits<std::uint64_t>::max()) {
    ++bank.nextAge;
  }
  return true;
}


bool releasePluckedStringVoice(
    PluckedStringBank& bank,
    std::uint32_t voiceId,
    std::uint32_t releaseFrames) noexcept {
  if (voiceId == 0U || releaseFrames == 0U) return false;
  bool released = false;
  for (PluckedStringVoice& voice : bank.voices) {
    if (!voice.active || voice.voiceId != voiceId) continue;
    voice.releaseFramesTotal = releaseFrames;
    voice.releaseFramesRemaining = releaseFrames;
    released = true;
  }
  return released;
}

bool renderPluckedStringBank(
    PluckedStringBank& bank,
    std::size_t frameCount,
    float* outputLeft,
    float* outputRight,
    PluckedStringBankStats* stats) noexcept {
  if (stats != nullptr) {
    *stats = {};
  }
  if (outputLeft == nullptr || outputRight == nullptr) {
    return false;
  }

  PluckedStringBankStats result{};
  for (PluckedStringVoice& voice : bank.voices) {
    if (!voice.active) {
      continue;
    }
    if (!renderPluckedString(voice, frameCount, outputLeft, outputRight)) {
      return false;
    }
    ++result.renderedVoices;
  }

  for (const PluckedStringVoice& voice : bank.voices) {
    if (voice.active) {
      ++result.activeVoices;
    }
  }
  if (stats != nullptr) {
    *stats = result;
  }
  return true;
}

}  // namespace music_master::audio
