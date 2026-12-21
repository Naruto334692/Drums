#include "music_master/realtime_engine.hpp"

#include <algorithm>
#include <cmath>
#include <limits>

namespace music_master::audio {

static_assert(std::atomic<std::uint32_t>::is_always_lock_free,
              "Realtime engine requires lock-free 32-bit atomics");

namespace {

constexpr float kMinSampleRate = 8000.0F;
constexpr float kMaxSampleRate = 192000.0F;
constexpr float kMaxGain = 2.0F;

bool validSampleRate(float sampleRate) noexcept {
  return std::isfinite(sampleRate) &&
      sampleRate >= kMinSampleRate &&
      sampleRate <= kMaxSampleRate;
}

bool validPluck(
    float frequencyHz,
    float sampleRate,
    float gain,
    float pan) noexcept {
  if (!std::isfinite(frequencyHz) || !std::isfinite(gain) || !std::isfinite(pan) ||
      frequencyHz < 20.0F || frequencyHz > 2000.0F ||
      frequencyHz >= sampleRate * 0.5F ||
      gain < 0.0F || gain > kMaxGain ||
      pan < -1.0F || pan > 1.0F) {
    return false;
  }

  const auto delayLength = static_cast<std::uint32_t>(
      std::lround(static_cast<double>(sampleRate) / frequencyHz));
  return delayLength >= 2U &&
      delayLength <= PluckedStringVoice::kMaxDelayFrames;
}

}  // namespace

RealtimePluckedStringEngine::RealtimePluckedStringEngine(
    float sampleRate,
    std::uint64_t startFrame) noexcept
    : valid_(validSampleRate(sampleRate)),
      sampleRate_(sampleRate),
      nextFrame_(startFrame),
      publishedFrameLow_(static_cast<std::uint32_t>(startFrame)),
      publishedFrameHigh_(static_cast<std::uint32_t>(startFrame >> 32U)) {}

bool RealtimePluckedStringEngine::schedulePluck(
    std::uint64_t startFrame,
    float frequencyHz,
    float gain,
    float pan,
    std::uint32_t seed,
    std::uint32_t voiceId) noexcept {
  if (!valid_ || !validPluck(frequencyHz, sampleRate_, gain, pan)) {
    return false;
  }
  if (hasScheduledFrame_ && startFrame < lastScheduledFrame_) {
    return false;
  }

  const std::uint32_t write = writeIndex_.load(std::memory_order_relaxed);
  const std::uint32_t read = readIndex_.load(std::memory_order_acquire);
  if (write - read >= kCommandCapacity) {
    return false;
  }

  commands_[write % kCommandCapacity] =
      PluckCommand{CommandType::Pluck, startFrame, frequencyHz, gain, pan, seed, voiceId, 0U};
  lastScheduledFrame_ = startFrame;
  hasScheduledFrame_ = true;
  writeIndex_.store(write + 1U, std::memory_order_release);
  return true;
}

bool RealtimePluckedStringEngine::schedulePluckRelease(
    std::uint64_t startFrame,
    std::uint32_t voiceId,
    std::uint32_t releaseFrames) noexcept {
  if (!valid_ || voiceId == 0U || releaseFrames == 0U ||
      releaseFrames > 192000U) return false;
  if (hasScheduledFrame_ && startFrame < lastScheduledFrame_) return false;

  const std::uint32_t write = writeIndex_.load(std::memory_order_relaxed);
  const std::uint32_t read = readIndex_.load(std::memory_order_acquire);
  if (write - read >= kCommandCapacity) return false;

  commands_[write % kCommandCapacity] =
      PluckCommand{CommandType::Release, startFrame, 0.0F, 0.0F, 0.0F, 0U,
                   voiceId, releaseFrames};
  lastScheduledFrame_ = startFrame;
  hasScheduledFrame_ = true;
  writeIndex_.store(write + 1U, std::memory_order_release);
  return true;
}

bool RealtimePluckedStringEngine::hasQueueCapacity(
    std::size_t commandCount) const noexcept {
  if (!valid_ || commandCount > kCommandCapacity) return false;
  const std::uint32_t write = writeIndex_.load(std::memory_order_relaxed);
  const std::uint32_t read = readIndex_.load(std::memory_order_acquire);
  const std::uint32_t queued = write - read;
  if (queued > kCommandCapacity) return false;
  return commandCount <= static_cast<std::size_t>(kCommandCapacity - queued);
}

bool RealtimePluckedStringEngine::renderBlock(
    std::size_t frameCount,
    float* outputLeft,
    float* outputRight,
    RealtimeEngineStats* stats) noexcept {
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
      for (const PluckedStringVoice& voice : voices_.voices) {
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
  const std::uint32_t availableWrite = writeIndex_.load(std::memory_order_acquire);
  std::uint32_t read = readIndex_.load(std::memory_order_relaxed);
  std::size_t renderedUntil = 0;

  while (read != availableWrite) {
    const PluckCommand command = commands_[read % kCommandCapacity];
    // An event on the right edge belongs to the following block.
    if (command.startFrame >= blockEnd) {
      break;
    }

    const std::uint64_t effectiveFrame =
        command.startFrame < blockStart ? blockStart : command.startFrame;
    const std::size_t commandOffset =
        static_cast<std::size_t>(effectiveFrame - blockStart);

    if (commandOffset > renderedUntil) {
      const std::size_t segmentFrames = commandOffset - renderedUntil;
      if (!renderPluckedStringBank(
              voices_, segmentFrames,
              outputLeft + renderedUntil, outputRight + renderedUntil)) {
        return false;
      }
      renderedUntil = commandOffset;
    }

    if (command.type == CommandType::Pluck) {
      if (triggerPluckedString(
              voices_, command.frequencyHz, sampleRate_,
              command.gain, command.pan, command.seed, command.voiceId)) {
        if (stats != nullptr) ++stats->commandsStarted;
      } else if (stats != nullptr) {
        ++stats->commandsRejected;
      }
    } else {
      if (releasePluckedStringVoice(voices_, command.voiceId, command.releaseFrames)) {
        if (stats != nullptr) ++stats->commandsReleased;
      } else if (stats != nullptr) {
        ++stats->commandsRejected;
      }
    }
    ++read;
  }

  if (renderedUntil < frameCount) {
    const std::size_t remainingFrames = frameCount - renderedUntil;
    if (!renderPluckedStringBank(
            voices_, remainingFrames,
            outputLeft + renderedUntil, outputRight + renderedUntil)) {
      return false;
    }
  }

  readIndex_.store(read, std::memory_order_release);
  nextFrame_ = blockEnd;
  // Publish a coherent 64-bit frame counter using only lock-free 32-bit atomics.
  publishedFrameSequence_.fetch_add(1U, std::memory_order_seq_cst);
  publishedFrameLow_.store(static_cast<std::uint32_t>(nextFrame_), std::memory_order_seq_cst);
  publishedFrameHigh_.store(static_cast<std::uint32_t>(nextFrame_ >> 32U), std::memory_order_seq_cst);
  publishedFrameSequence_.fetch_add(1U, std::memory_order_seq_cst);

  if (stats != nullptr) {
    for (const PluckedStringVoice& voice : voices_.voices) {
      if (voice.active) {
        ++stats->activeVoices;
      }
    }
  }
  return true;
}

std::uint64_t RealtimePluckedStringEngine::currentFrame() const noexcept {
  for (;;) {
    const std::uint32_t sequenceBefore =
        publishedFrameSequence_.load(std::memory_order_seq_cst);
    if ((sequenceBefore & 1U) != 0U) {
      continue;
    }

    const std::uint32_t low = publishedFrameLow_.load(std::memory_order_seq_cst);
    const std::uint32_t high = publishedFrameHigh_.load(std::memory_order_seq_cst);
    const std::uint32_t sequenceAfter =
        publishedFrameSequence_.load(std::memory_order_seq_cst);

    if (sequenceBefore == sequenceAfter) {
      return (static_cast<std::uint64_t>(high) << 32U) | low;
    }
  }
}

}  // namespace music_master::audio
