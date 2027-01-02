#include "music_master/realtime_engine.hpp"
#include "music_master/realtime_synth.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <limits>
#include <string>
#include <vector>

using music_master::audio::RealtimeEngineStats;
using music_master::audio::RealtimePluckedStringEngine;
using music_master::audio::RealtimeElectronicSynth;
using music_master::audio::RealtimeSynthStats;
using music_master::audio::SynthWaveform;
using music_master::audio::mixStereoWithSoftLimit;

namespace {
int failures = 0;

void check(const std::string& name, bool condition) {
  std::cout << (condition ? "OK   " : "FAIL ") << name << '\n';
  if (!condition) {
    ++failures;
  }
}

double energy(const std::vector<float>& values, std::size_t begin, std::size_t end) {
  double result = 0.0;
  for (std::size_t i = begin; i < end; ++i) {
    result += static_cast<double>(values[i]) * values[i];
  }
  return result;
}

bool allZero(const std::vector<float>& values, std::size_t begin, std::size_t end) {
  return std::all_of(
      values.begin() + static_cast<std::ptrdiff_t>(begin),
      values.begin() + static_cast<std::ptrdiff_t>(end),
      [](float value) { return value == 0.0F; });
}
}  // namespace

int main() {
  constexpr float sampleRate = 48000.0F;

  // Commands are rendered at exact sample-frame positions with stereo pan.
  {
    RealtimePluckedStringEngine engine(sampleRate);
    std::vector<float> left(256, 1.0F);
    std::vector<float> right(256, 1.0F);
    RealtimeEngineStats stats{};

    check("accepts valid sample-frame pluck", engine.schedulePluck(64, 220.0F, 0.5F, -1.0F, 123U));
    check("renders scheduled block", engine.renderBlock(left.size(), left.data(), right.data(), &stats));
    check("silence is preserved before trigger frame", allZero(left, 0, 64) && allZero(right, 0, 64));
    check("pluck begins at requested frame", energy(left, 64, left.size()) > 0.001);
    check("hard-left pluck isolates right channel", energy(right, 0, right.size()) == 0.0);
    check("reports started command and active voice", stats.commandsStarted == 1U && stats.activeVoices == 1U);
    check("publishes completed block frame", engine.currentFrame() == 256U);
  }

  // Splitting the device callback into blocks must not alter generated samples.
  {
    RealtimePluckedStringEngine whole(sampleRate);
    RealtimePluckedStringEngine split(sampleRate);
    constexpr std::size_t totalFrames = 1024;
    std::vector<float> wholeLeft(totalFrames), wholeRight(totalFrames);
    std::vector<float> splitLeft(totalFrames), splitRight(totalFrames);

    check("queues identical pluck for block comparison",
          whole.schedulePluck(37, 329.63F, 0.35F, 0.2F, 77U) &&
          split.schedulePluck(37, 329.63F, 0.35F, 0.2F, 77U));
    check("renders one large block", whole.renderBlock(totalFrames, wholeLeft.data(), wholeRight.data()));

    bool splitOk = true;
    for (std::size_t offset = 0; offset < totalFrames; offset += 64U) {
      const std::size_t count = std::min<std::size_t>(64U, totalFrames - offset);
      splitOk = split.renderBlock(
          count, splitLeft.data() + offset, splitRight.data() + offset) && splitOk;
    }
    check("renders 64-frame device callback blocks", splitOk);

    double maxError = 0.0;
    for (std::size_t i = 0; i < totalFrames; ++i) {
      maxError = std::max(maxError,
          std::abs(static_cast<double>(wholeLeft[i] - splitLeft[i])));
      maxError = std::max(maxError,
          std::abs(static_cast<double>(wholeRight[i] - splitRight[i])));
    }
    check("output is identical across callback block sizes", maxError < 1.0e-7);
  }

  // A command on a block boundary must not be pulled into the previous block.
  {
    RealtimePluckedStringEngine engine(sampleRate);
    std::vector<float> firstLeft(128), firstRight(128);
    std::vector<float> secondLeft(64), secondRight(64);
    RealtimeEngineStats firstStats{};

    check("queues command on next-block boundary", engine.schedulePluck(128, 440.0F, 0.4F, 0.0F, 5U));
    check("renders block preceding boundary", engine.renderBlock(128, firstLeft.data(), firstRight.data(), &firstStats));
    check("boundary command remains queued", firstStats.commandsStarted == 0U && allZero(firstLeft, 0, 128));
    check("renders block beginning at event frame", engine.renderBlock(64, secondLeft.data(), secondRight.data()));
    check("boundary event starts in following block", energy(secondLeft, 0, secondLeft.size()) > 0.001);
  }

  // The queue is bounded and enforces the single-producer ordering contract.
  {
    RealtimePluckedStringEngine engine(sampleRate);
    check("rejects out-of-order scheduling setup", engine.schedulePluck(100, 220.0F));
    check("rejects decreasing event frame", !engine.schedulePluck(99, 330.0F));
    check("rejects invalid low frequency", !engine.schedulePluck(101, 5.0F));
    check("rejects invalid pan", !engine.schedulePluck(101, 330.0F, 0.2F, 1.5F));

    RealtimePluckedStringEngine full(sampleRate);
    check("empty queue can admit a complete 64-command plan",
          full.hasQueueCapacity(RealtimePluckedStringEngine::kCommandCapacity));
    check("queue preflight rejects a request larger than capacity",
          !full.hasQueueCapacity(RealtimePluckedStringEngine::kCommandCapacity + 1U));
    bool filled = true;
    for (std::size_t i = 0; i < RealtimePluckedStringEngine::kCommandCapacity; ++i) {
      filled = full.schedulePluck(0, 220.0F + static_cast<float>(i), 0.1F, 0.0F,
                                  static_cast<std::uint32_t>(i + 1U)) && filled;
    }
    check("fills fixed 64-command queue", filled);
    check("preflight detects a full queue", !full.hasQueueCapacity(1U));
    check("rejects overflow instead of allocating", !full.schedulePluck(0, 440.0F));
    std::vector<float> left(128), right(128);
    RealtimeEngineStats stats{};
    check("consumes queued commands", full.renderBlock(left.size(), left.data(), right.data(), &stats));
    check("starts queued commands and caps active voices",
          stats.commandsStarted == RealtimePluckedStringEngine::kCommandCapacity &&
          stats.activeVoices == 16U);
    check("queue reports full capacity after consumption", full.hasQueueCapacity(64U));
    check("queue accepts new commands after consumption", full.schedulePluck(128, 660.0F));
    check("preflight accounts for the newly queued command",
          full.hasQueueCapacity(63U) && !full.hasQueueCapacity(64U));
  }

  // 64-bit sample-frame publication remains coherent across the 32-bit boundary.
  {
    constexpr std::uint64_t startFrame = 0xFFFFFFF0ULL;
    RealtimePluckedStringEngine engine(sampleRate, startFrame);
    std::vector<float> silenceLeft(32), silenceRight(32);
    check("renders block across low-word wrap",
          engine.renderBlock(32, silenceLeft.data(), silenceRight.data()));
    check("publishes full 64-bit frame position",
          engine.currentFrame() == 0x100000010ULL);

    const std::uint64_t eventFrame = engine.currentFrame() + 8U;
    std::vector<float> left(64), right(64);
    check("schedules note beyond 32-bit frame boundary",
          engine.schedulePluck(eventFrame, 440.0F, 0.3F, 0.0F, 18U));
    check("renders note beyond 32-bit frame boundary",
          engine.renderBlock(64, left.data(), right.data()));
    check("high-word timeline keeps exact note offset",
          allZero(left, 0, 8) && energy(left, 8, left.size()) > 0.001);
    check("64-bit timeline advances correctly",
          engine.currentFrame() == 0x100000050ULL);
  }


  // Sample-frame pluck note-off releases the matching voice without a click.
  {
    RealtimePluckedStringEngine whole(sampleRate);
    RealtimePluckedStringEngine split(sampleRate);
    constexpr std::uint32_t voiceId = 42U;
    constexpr std::size_t totalFrames = 256;
    std::vector<float> wholeLeft(totalFrames), wholeRight(totalFrames);
    std::vector<float> splitLeft(totalFrames), splitRight(totalFrames);
    RealtimeEngineStats stats{};

    check("queues pluck with a stable voice ID",
          whole.schedulePluck(0, 330.0F, 0.4F, 0.0F, 91U, voiceId));
    check("queues matching sample-frame note-off",
          whole.schedulePluckRelease(64, voiceId, 64U));
    check("renders pluck and release in one block",
          whole.renderBlock(totalFrames, wholeLeft.data(), wholeRight.data(), &stats));
    check("reports note-on and note-off commands",
          stats.commandsStarted == 1U && stats.commandsReleased == 1U &&
          stats.commandsRejected == 0U && stats.activeVoices == 0U);
    check("keeps sound before the release frame", energy(wholeLeft, 0, 64) > 0.001);
    check("fades smoothly during the release window", energy(wholeLeft, 64, 128) > 0.0001);
    check("is silent after the requested release window",
          allZero(wholeLeft, 128, totalFrames) && allZero(wholeRight, 128, totalFrames));

    check("queues identical pluck and release for split-block comparison",
          split.schedulePluck(0, 330.0F, 0.4F, 0.0F, 91U, voiceId) &&
          split.schedulePluckRelease(64, voiceId, 64U));
    bool splitOk = true;
    for (std::size_t offset = 0; offset < totalFrames; offset += 64U) {
      splitOk = split.renderBlock(
          64U, splitLeft.data() + offset, splitRight.data() + offset) && splitOk;
    }
    check("renders split release callbacks", splitOk);
    double maxError = 0.0;
    for (std::size_t i = 0; i < totalFrames; ++i) {
      maxError = std::max(maxError,
          std::abs(static_cast<double>(wholeLeft[i] - splitLeft[i])));
      maxError = std::max(maxError,
          std::abs(static_cast<double>(wholeRight[i] - splitRight[i])));
    }
    check("note-off audio is identical across callback block sizes", maxError < 1.0e-7);

    RealtimePluckedStringEngine invalid(sampleRate);
    check("rejects note-off with reserved zero voice ID",
          !invalid.schedulePluckRelease(0, 0U, 64U));
    check("rejects zero-length note-off release",
          !invalid.schedulePluckRelease(0, voiceId, 0U));
  }

  // Repeated consume/refill cycles reuse ring slots without growing storage.
  {
    RealtimePluckedStringEngine engine(sampleRate);
    std::vector<float> left(64), right(64);
    bool cyclesOk = true;
    for (std::uint64_t cycle = 0; cycle < 12U; ++cycle) {
      cyclesOk = engine.schedulePluck(cycle * 64U, 330.0F, 0.15F, 0.0F,
                                      static_cast<std::uint32_t>(cycle + 1U)) && cyclesOk;
      cyclesOk = engine.renderBlock(64, left.data(), right.data()) && cyclesOk;
    }
    check("reuses SPSC ring slots across multiple cycles", cyclesOk);
    check("ring reuse keeps frame cursor monotonic", engine.currentFrame() == 768U);
  }

  // Guitar plucks and electronic keys share one allocation-free stereo output.
  {
    RealtimePluckedStringEngine guitar(sampleRate);
    RealtimeElectronicSynth keys(sampleRate);
    constexpr std::size_t firstBlockFrames = 2048U;
    std::vector<float> guitarLeft(firstBlockFrames), guitarRight(firstBlockFrames);
    std::vector<float> keysLeft(firstBlockFrames), keysRight(firstBlockFrames);
    std::vector<float> mixed(firstBlockFrames * 2U);
    RealtimeEngineStats guitarStats{};
    RealtimeSynthStats keysStats{};

    check("queues a guitar pluck and keyboard tone at the same frame",
          guitar.schedulePluck(0U, 220.0F, 1.8F, -0.35F, 123U, 501U) &&
          keys.scheduleNoteOn(0U, 502U, 440.0F, 1.8F, 0.35F, SynthWaveform::Sine));
    check("renders the guitar source", guitar.renderBlock(
        firstBlockFrames, guitarLeft.data(), guitarRight.data(), &guitarStats));
    check("renders the keyboard source", keys.renderBlock(
        firstBlockFrames, keysLeft.data(), keysRight.data(), &keysStats));
    check("both instruments are active in the same audio block",
          guitarStats.activeVoices == 1U && keysStats.activeVoices == 1U);
    check("guitar and keyboard independently produce audio",
          energy(guitarLeft, 0U, firstBlockFrames) > 0.001 &&
          energy(keysLeft, 0U, firstBlockFrames) > 0.001);
    check("mixes guitar and keyboard into one interleaved stereo buffer",
          mixStereoWithSoftLimit(guitarLeft.data(), guitarRight.data(),
                                 keysLeft.data(), keysRight.data(),
                                 firstBlockFrames, mixed.data()));
    check("shared mix remains finite and bounded",
          std::all_of(mixed.begin(), mixed.end(), [](float value) {
            return std::isfinite(value) && std::abs(value) <= 1.0F;
          }));
    check("soft limiter handles a combined source peak",
          std::any_of(mixed.begin(), mixed.end(), [](float value) {
            return std::abs(value) > 0.90F;
          }));

    check("releases only the guitar voice",
          guitar.schedulePluckRelease(guitar.currentFrame(), 501U, 128U));
    std::vector<float> guitarReleaseLeft(256U), guitarReleaseRight(256U);
    std::vector<float> keysHeldLeft(256U), keysHeldRight(256U);
    std::vector<float> releaseMix(512U);
    check("renders guitar release independently", guitar.renderBlock(
        256U, guitarReleaseLeft.data(), guitarReleaseRight.data(), &guitarStats));
    check("keyboard continues while guitar is released", keys.renderBlock(
        256U, keysHeldLeft.data(), keysHeldRight.data(), &keysStats));
    check("guitar retires while keyboard remains active",
          guitarStats.activeVoices == 0U && keysStats.activeVoices == 1U &&
          allZero(guitarReleaseLeft, 128U, guitarReleaseLeft.size()) &&
          allZero(guitarReleaseRight, 128U, guitarReleaseRight.size()));
    check("remaining keyboard still produces audible output",
          energy(keysHeldLeft, 0U, keysHeldLeft.size()) > 0.001);
    check("mixed output remains available after guitar release",
          mixStereoWithSoftLimit(guitarReleaseLeft.data(), guitarReleaseRight.data(),
                                 keysHeldLeft.data(), keysHeldRight.data(),
                                 256U, releaseMix.data()));

    check("releases keyboard independently", keys.scheduleNoteOff(keys.currentFrame(), 502U));
    std::vector<float> keysReleaseLeft(4096U), keysReleaseRight(4096U);
    check("renders the keyboard release tail", keys.renderBlock(
        keysReleaseLeft.size(), keysReleaseLeft.data(), keysReleaseRight.data(), &keysStats));
    check("both instruments are silent after their own release",
          guitarStats.activeVoices == 0U && keysStats.activeVoices == 0U &&
          allZero(keysReleaseLeft, 3360U, keysReleaseLeft.size()) &&
          allZero(keysReleaseRight, 3360U, keysReleaseRight.size()));
  }

  // Mixer rejects incomplete buffers and safely ignores non-finite samples.
  {
    float output[2] = {1.0F, 1.0F};
    check("rejects a missing non-empty mixer input",
          !mixStereoWithSoftLimit(nullptr, output, output, output, 1U, output));
    check("accepts a zero-frame mixer call",
          mixStereoWithSoftLimit(nullptr, nullptr, nullptr, nullptr, 0U, output));
    check("rejects output frame-count overflow",
          !mixStereoWithSoftLimit(nullptr, nullptr, nullptr, nullptr,
                                  std::numeric_limits<std::size_t>::max() / 2U + 1U,
                                  output));
    const float nanInput[1] = {std::numeric_limits<float>::quiet_NaN()};
    const float finiteInput[1] = {0.25F};
    check("converts non-finite mixed samples to silence",
          mixStereoWithSoftLimit(nanInput, finiteInput, finiteInput, finiteInput, 1U, output) &&
          output[0] == 0.0F && std::isfinite(output[1]));
  }

  // Invalid engine configuration and buffer arguments fail explicitly.
  {
    RealtimePluckedStringEngine invalid(100.0F);
    std::vector<float> left(16), right(16);
    check("rejects invalid sample-rate engine", !invalid.isValid());
    check("invalid engine cannot queue commands", !invalid.schedulePluck(0, 440.0F));
    check("invalid engine cannot render", !invalid.renderBlock(16, left.data(), right.data()));
    RealtimePluckedStringEngine valid(sampleRate);
    check("rejects null left buffer", !valid.renderBlock(16, nullptr, right.data()));
  }

  std::cout << (failures == 0 ? "All real-time engine checks passed.\n" :
      "Real-time engine checks failed: " + std::to_string(failures) + "\n");
  return failures == 0 ? 0 : 1;
}
