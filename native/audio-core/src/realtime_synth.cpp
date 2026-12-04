#include "music_master/realtime_synth.hpp"

#include <algorithm>
#include <cmath>
#include <limits>

namespace music_master::audio {

static_assert(std::atomic<std::uint32_t>::is_always_lock_free,
              "Realtime synth requires lock-free 32-bit atomics");

namespace {

constexpr float kMinSampleRate = 8000.0F;
constexpr float kMaxSampleRate = 192000.0F;
constexpr float kMinFrequency = 20.0F;
constexpr float kMaxFrequency = 20000.0F;
constexpr float kMaxGain = 2.0F;
constexpr float kSustainLevel = 0.82F;
constexpr double kPi = 3.1415926535897932384626433832795;
constexpr double kTwoPi = 2.0 * kPi;

bool validSampleRate(float sampleRate) noexcept {
  return std::isfinite(sampleRate) &&
      sampleRate >= kMinSampleRate &&
      sampleRate <= kMaxSampleRate;
}

bool validWaveform(SynthWaveform waveform) noexcept {
  const auto value = static_cast<std::uint8_t>(waveform);
  return value <= static_cast<std::uint8_t>(SynthWaveform::Square);
}

}  // namespace

RealtimeElectronicSynth::RealtimeElectronicSynth(
    float sampleRate,
    std::uint64_t startFrame) noexcept
    : valid_(validSampleRate(sampleRate)),
      sampleRate_(sampleRate),
      nextFrame_(startFrame),
      publishedFrameLow_(static_cast<std::uint32_t>(startFrame)),
      publishedFrameHigh_(static_cast<std::uint32_t>(startFrame >> 32U)) {
  if (valid_) {
    attackFrames_ = static_cast<std::uint32_t>(
        std::max(1.0, std::round(static_cast<double>(sampleRate_) * 0.005)));
    releaseFrames_ = static_cast<std::uint32_t>(
        std::max(1.0, std::round(static_cast<double>(sampleRate_) * 0.070)));
  }
}

bool RealtimeElectronicSynth::enqueue(const Command& command) noexcept {
  if (!valid_) {
    return false;
  }
  if (hasScheduledFrame_ && command.startFrame < lastScheduledFrame_) {
    return false;
  }

  const std::uint32_t write = writeIndex_.load(std::memory_order_relaxed);
  const std::uint32_t read = readIndex_.load(std::memory_order_acquire);
  if (write - read >= kCommandCapacity) {
    return false;
  }

  commands_[write % kCommandCapacity] = command;
  lastScheduledFrame_ = command.startFrame;
  hasScheduledFrame_ = true;
  writeIndex_.store(write + 1U, std::memory_order_release);
  return true;
}

bool RealtimeElectronicSynth::scheduleNoteOn(
    std::uint64_t startFrame,
    std::uint32_t voiceId,
    float frequencyHz,
    float gain,
    float pan,
    SynthWaveform waveform) noexcept {
  if (!valid_ ||
      !std::isfinite(frequencyHz) ||
      frequencyHz < kMinFrequency ||
      frequencyHz > kMaxFrequency ||
      frequencyHz >= sampleRate_ * 0.5F ||
      !std::isfinite(gain) || gain < 0.0F || gain > kMaxGain ||
      !std::isfinite(pan) || pan < -1.0F || pan > 1.0F ||
      !validWaveform(waveform)) {
    return false;
  }

  Command command{};
  command.startFrame = startFrame;
  command.voiceId = voiceId;
  command.frequencyHz = frequencyHz;
  command.gain = gain;
  command.pan = pan;
  // Expensive trigonometry is evaluated on the control producer, not in the
  // realtime audio callback.
  const double phaseStep = static_cast<double>(frequencyHz) / sampleRate_;
  const double phaseAngle = kTwoPi * phaseStep;
  const double panAngle = (static_cast<double>(pan) + 1.0) * kPi * 0.25;
  command.phaseStep = static_cast<float>(phaseStep);
  command.stepSine = static_cast<float>(std::sin(phaseAngle));
  command.stepCosine = static_cast<float>(std::cos(phaseAngle));
  command.leftPan = static_cast<float>(std::cos(panAngle));
  command.rightPan = static_cast<float>(std::sin(panAngle));
  command.waveform = waveform;
  command.type = CommandType::NoteOn;
  return enqueue(command);
}

bool RealtimeElectronicSynth::scheduleNoteOff(
    std::uint64_t startFrame,
    std::uint32_t voiceId) noexcept {
  Command command{};
  command.startFrame = startFrame;
  command.voiceId = voiceId;
  command.type = CommandType::NoteOff;
  return enqueue(command);
}

bool RealtimeElectronicSynth::startVoice(const Command& command) noexcept {
  std::size_t selected = kVoiceCount;
  std::uint64_t oldestAge = std::numeric_limits<std::uint64_t>::max();

  // Reusing an ID retriggers the same logical key rather than creating a stuck
  // duplicate voice.
  for (std::size_t i = 0; i < kVoiceCount; ++i) {
    if (voices_[i].active && voices_[i].voiceId == command.voiceId) {
      selected = i;
      break;
    }
  }

  if (selected == kVoiceCount) {
    for (std::size_t i = 0; i < kVoiceCount; ++i) {
      if (!voices_[i].active) {
        selected = i;
        break;
      }
      if (voices_[i].age < oldestAge) {
        oldestAge = voices_[i].age;
        selected = i;
      }
    }
  }

  if (selected >= kVoiceCount) {
    return false;
  }

  Voice voice{};
  voice.active = true;
  voice.voiceId = command.voiceId;
  voice.age = nextAge_;
  voice.phase = 0.0F;
  voice.phaseStep = command.phaseStep;
  voice.sine = 0.0F;
  voice.cosine = 1.0F;
  voice.stepSine = command.stepSine;
  voice.stepCosine = command.stepCosine;
  voice.gain = command.gain;
  voice.pan = command.pan;
  voice.leftPan = command.leftPan;
  voice.rightPan = command.rightPan;
  voice.waveform = command.waveform;
  voice.attackFrames = attackFrames_;
  voice.releaseFrames = releaseFrames_;
  voices_[selected] = voice;

  if (nextAge_ < std::numeric_limits<std::uint64_t>::max()) {
    ++nextAge_;
  }
  return true;
}

bool RealtimeElectronicSynth::releaseVoice(std::uint32_t voiceId) noexcept {
  for (Voice& voice : voices_) {
    if (voice.active && voice.voiceId == voiceId) {
      if (!voice.releasing) {
        voice.releaseStartLevel = currentEnvelope(voice);
        voice.releasePosition = 0;
        voice.releasing = true;
      }
      return true;
    }
  }
  return false;
}

float RealtimeElectronicSynth::currentEnvelope(const Voice& voice) noexcept {
  const std::uint32_t attackPosition =
      std::min(voice.attackPosition, voice.attackFrames);
  return kSustainLevel *
      static_cast<float>(attackPosition) /
      static_cast<float>(voice.attackFrames);
}

float RealtimeElectronicSynth::polyBlep(
    float phase,
    float phaseStep) noexcept {
  if (phaseStep <= 0.0F) {
    return 0.0F;
  }
  if (phase < phaseStep) {
    const float t = phase / phaseStep;
    return t + t - t * t - 1.0F;
  }
  if (phase > 1.0F - phaseStep) {
    const float t = (phase - 1.0F) / phaseStep;
    return t * t + t + t + 1.0F;
  }
  return 0.0F;
}

float RealtimeElectronicSynth::oscillatorSample(const Voice& voice) noexcept {
  switch (voice.waveform) {
    case SynthWaveform::Sine:
      return voice.sine;
    case SynthWaveform::Triangle:
      return 1.0F - 4.0F * std::abs(voice.phase - 0.5F);
    case SynthWaveform::Saw:
      return 2.0F * voice.phase - 1.0F -
          polyBlep(voice.phase, voice.phaseStep);
    case SynthWaveform::Square: {
      const float shifted = voice.phase < 0.5F
          ? voice.phase + 0.5F
          : voice.phase - 0.5F;
      const float raw = voice.phase < 0.5F ? 1.0F : -1.0F;
      return raw + polyBlep(voice.phase, voice.phaseStep) -
          polyBlep(shifted, voice.phaseStep);
    }
  }
  return 0.0F;
}

void RealtimeElectronicSynth::renderSegment(
    std::size_t frameCount,
    float* outputLeft,
    float* outputRight) noexcept {
  for (Voice& voice : voices_) {
    if (!voice.active) {
      continue;
    }

    for (std::size_t frame = 0; frame < frameCount; ++frame) {
      float level = 0.0F;
      if (voice.releasing) {
        if (voice.releasePosition >= voice.releaseFrames) {
          voice.active = false;
          break;
        }
        const float progress =
            static_cast<float>(voice.releasePosition) /
            static_cast<float>(voice.releaseFrames);
        level = voice.releaseStartLevel * (1.0F - progress);
        ++voice.releasePosition;
      } else {
        level = currentEnvelope(voice);
        if (voice.attackPosition < voice.attackFrames) {
          ++voice.attackPosition;
        }
      }

      const float sample = oscillatorSample(voice) * voice.gain * level;
      outputLeft[frame] += sample * voice.leftPan;
      outputRight[frame] += sample * voice.rightPan;

      const float nextSine =
          voice.sine * voice.stepCosine + voice.cosine * voice.stepSine;
      const float nextCosine =
          voice.cosine * voice.stepCosine - voice.sine * voice.stepSine;
      voice.sine = nextSine;
      voice.cosine = nextCosine;

      voice.phase += voice.phaseStep;
      if (voice.phase >= 1.0F) {
        voice.phase -= 1.0F;
      }

      ++voice.oscillatorCounter;
      if ((voice.oscillatorCounter & 127U) == 0U) {
        // One Newton step approximates 1/sqrt(norm) near unity, avoiding sqrt
        // and division in the realtime callback while bounding phase drift.
        const float normSquared =
            voice.sine * voice.sine + voice.cosine * voice.cosine;
        const float correction = 1.5F - 0.5F * normSquared;
        voice.sine *= correction;
        voice.cosine *= correction;
      }
    }
  }
}

bool RealtimeElectronicSynth::renderBlock(
    std::size_t frameCount,
    float* outputLeft,
    float* outputRight,
    RealtimeSynthStats* stats) noexcept {
  if (stats != nullptr) {
    *stats = {};
  }
  if (!valid_ || outputLeft == nullptr || outputRight == nullptr) {
    return false;
  }
  if (frameCount > 0 &&
      frameCount > std::numeric_limits<std::uint64_t>::max() - nextFrame_) {
    return false;
  }

  if (frameCount == 0) {
    if (stats != nullptr) {
      for (const Voice& voice : voices_) {
        if (voice.active) {
          ++stats->activeVoices;
        }
      }
    }
    return true;
  }

  std::fill_n(outputLeft, frameCount, 0.0F);
  std::fill_n(outputRight, frameCount, 0.0F);

  const std::uint64_t blockStart = nextFrame_;
  const std::uint64_t blockEnd = blockStart + frameCount;
  const std::uint32_t availableWrite =
      writeIndex_.load(std::memory_order_acquire);
  std::uint32_t read = readIndex_.load(std::memory_order_relaxed);
  std::size_t renderedUntil = 0;

  while (read != availableWrite) {
    const Command command = commands_[read % kCommandCapacity];
    // Events on the right edge are handled by the next callback.
    if (command.startFrame >= blockEnd) {
      break;
    }

    const std::uint64_t effectiveFrame =
        command.startFrame < blockStart ? blockStart : command.startFrame;
    const std::size_t commandOffset =
        static_cast<std::size_t>(effectiveFrame - blockStart);

    if (commandOffset > renderedUntil) {
      renderSegment(
          commandOffset - renderedUntil,
          outputLeft + renderedUntil,
          outputRight + renderedUntil);
      renderedUntil = commandOffset;
    }

    bool accepted = false;
    if (command.type == CommandType::NoteOn) {
      accepted = startVoice(command);
      if (accepted && stats != nullptr) {
        ++stats->notesStarted;
      }
    } else {
      accepted = releaseVoice(command.voiceId);
      if (accepted && stats != nullptr) {
        ++stats->notesReleased;
      }
    }
    if (!accepted && stats != nullptr) {
      ++stats->commandsRejected;
    }
    ++read;
  }

  if (renderedUntil < frameCount) {
    renderSegment(
        frameCount - renderedUntil,
        outputLeft + renderedUntil,
        outputRight + renderedUntil);
  }

  readIndex_.store(read, std::memory_order_release);
  nextFrame_ = blockEnd;
  publishedFrameSequence_.fetch_add(1U, std::memory_order_seq_cst);
  publishedFrameLow_.store(
      static_cast<std::uint32_t>(nextFrame_), std::memory_order_seq_cst);
  publishedFrameHigh_.store(
      static_cast<std::uint32_t>(nextFrame_ >> 32U), std::memory_order_seq_cst);
  publishedFrameSequence_.fetch_add(1U, std::memory_order_seq_cst);

  if (stats != nullptr) {
    for (const Voice& voice : voices_) {
      if (voice.active) {
        ++stats->activeVoices;
      }
    }
  }
  return true;
}

std::uint64_t RealtimeElectronicSynth::currentFrame() const noexcept {
  for (;;) {
    const std::uint32_t sequenceBefore =
        publishedFrameSequence_.load(std::memory_order_seq_cst);
    if ((sequenceBefore & 1U) != 0U) {
      continue;
    }

    const std::uint32_t low =
        publishedFrameLow_.load(std::memory_order_seq_cst);
    const std::uint32_t high =
        publishedFrameHigh_.load(std::memory_order_seq_cst);
    const std::uint32_t sequenceAfter =
        publishedFrameSequence_.load(std::memory_order_seq_cst);

    if (sequenceBefore == sequenceAfter) {
      return (static_cast<std::uint64_t>(high) << 32U) | low;
    }
  }
}

}  // namespace music_master::audio
