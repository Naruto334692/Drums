#include "music_master/audio_core.hpp"

#include <algorithm>
#include <cmath>
#include <iostream>
#include <limits>
#include <string>
#include <vector>

using music_master::audio::NoteEvent;
using music_master::audio::PluckedStringBank;
using music_master::audio::PluckedStringBankStats;
using music_master::audio::PluckedStringVoice;
using music_master::audio::RenderStats;
using music_master::audio::Waveform;
using music_master::audio::renderPluckedString;
using music_master::audio::renderPluckedStringBank;
using music_master::audio::renderStereo;
using music_master::audio::startPluckedString;
using music_master::audio::triggerPluckedString;

namespace {
int failures = 0;

void check(const std::string& name, bool condition) {
  std::cout << (condition ? "OK   " : "FAIL ") << name << '\n';
  if (!condition) ++failures;
}

double energy(const std::vector<float>& values) {
  double sum = 0.0;
  for (const float value : values) sum += static_cast<double>(value) * value;
  return sum;
}

bool allZero(const std::vector<float>& values, std::size_t begin, std::size_t end) {
  for (std::size_t i = begin; i < end; ++i) {
    if (values[i] != 0.0F) return false;
  }
  return true;
}
}  // namespace

int main() {
  constexpr float sampleRate = 48000.0F;

  // Event starts on the exact requested sample and has a short attack ramp.
  {
    std::vector<float> left(32), right(32);
    const NoteEvent event{108, 16, 6000.0F, 0.8F, 0.0F, 4, 4, Waveform::Sine};
    RenderStats stats{};
    const bool rendered = renderStereo(&event, 1, 100, left.size(), sampleRate, left.data(), right.data(), &stats);
    check("accepts valid sample block", rendered);
    check("silence before exact event frame", allZero(left, 0, 8) && allZero(right, 0, 8));
    check("attack starts at event frame", left[8] == 0.0F && right[8] == 0.0F);
    check("attack rises on next sample", left[9] > 0.0F && right[9] > 0.0F);
    check("counts rendered event", stats.renderedEvents == 1 && stats.skippedEvents == 0);
  }

  // Equal-power panning.
  {
    const NoteEvent leftEvent{0, 512, 997.0F, 0.5F, -1.0F, 0, 0, Waveform::Sine};
    const NoteEvent rightEvent{0, 512, 997.0F, 0.5F, 1.0F, 0, 0, Waveform::Sine};
    const NoteEvent centerEvent{0, 512, 997.0F, 0.5F, 0.0F, 0, 0, Waveform::Sine};
    std::vector<float> left(512), right(512), centerLeft(512), centerRight(512);
    renderStereo(&leftEvent, 1, 0, 512, sampleRate, left.data(), right.data());
    check("hard-left pan isolates right channel", energy(right) < 1e-12 && energy(left) > 1.0);
    renderStereo(&rightEvent, 1, 0, 512, sampleRate, left.data(), right.data());
    check("hard-right pan isolates left channel", energy(left) < 1e-12 && energy(right) > 1.0);
    renderStereo(&centerEvent, 1, 0, 512, sampleRate, centerLeft.data(), centerRight.data());
    check("center pan has equal channel energy", std::abs(energy(centerLeft) - energy(centerRight)) < 1e-6);
    check("center pan preserves equal-power total", std::abs(energy(centerLeft) + energy(centerRight) - energy(right)) < 1e-5);
  }

  // Multiple simultaneous events are summed, not clipped.
  {
    const NoteEvent single{0, 256, 440.0F, 0.2F, 0.0F, 0, 0, Waveform::Sine};
    const NoteEvent chord[2] = {single, single};
    std::vector<float> oneLeft(256), oneRight(256), chordLeft(256), chordRight(256);
    renderStereo(&single, 1, 0, 256, sampleRate, oneLeft.data(), oneRight.data());
    renderStereo(chord, 2, 0, 256, sampleRate, chordLeft.data(), chordRight.data());
    check("two notes sum into polyphonic block", std::abs(chordLeft[64] - 2.0F * oneLeft[64]) < 1e-5F);
    check("core leaves headroom management to mixer", chordLeft[64] <= 0.4F && chordRight[64] <= 0.4F);
  }

  // Rendering adjacent blocks must preserve phase and envelope.
  {
    const NoteEvent event{13, 900, 523.25F, 0.35F, -0.25F, 24, 80, Waveform::Sine};
    constexpr std::size_t totalFrames = 512;
    std::vector<float> wholeLeft(totalFrames), wholeRight(totalFrames), splitLeft(totalFrames), splitRight(totalFrames);
    renderStereo(&event, 1, 0, totalFrames, sampleRate, wholeLeft.data(), wholeRight.data());
    for (std::size_t offset = 0; offset < totalFrames; offset += 64) {
      const std::size_t count = std::min<std::size_t>(64, totalFrames - offset);
      renderStereo(&event, 1, offset, count, sampleRate, splitLeft.data() + offset, splitRight.data() + offset);
    }
    double maxError = 0.0;
    for (std::size_t i = 0; i < totalFrames; ++i) {
      maxError = std::max(maxError, std::abs(static_cast<double>(wholeLeft[i] - splitLeft[i])));
      maxError = std::max(maxError, std::abs(static_cast<double>(wholeRight[i] - splitRight[i])));
    }
    check("64-frame blocks preserve phase and envelope", maxError < 2e-5);
  }

  // Malformed note events are ignored, and invalid API arguments are rejected.
  {
    const NoteEvent invalid[3] = {
        {0, 0, 440.0F, 0.2F, 0.0F, 0, 0, Waveform::Sine},
        {0, 128, std::numeric_limits<float>::quiet_NaN(), 0.2F, 0.0F, 0, 0, Waveform::Sine},
        {0, 128, 440.0F, 0.2F, 1.5F, 0, 0, Waveform::Sine},
    };
    std::vector<float> left(128, 1.0F), right(128, 1.0F);
    RenderStats stats{};
    const bool ok = renderStereo(invalid, 3, 0, 128, sampleRate, left.data(), right.data(), &stats);
    check("skips malformed note events", ok && stats.skippedEvents == 3 && stats.renderedEvents == 0);
    check("skipped events leave deterministic silence", allZero(left, 0, left.size()) && allZero(right, 0, right.size()));
    check("rejects invalid sample rate", !renderStereo(nullptr, 0, 0, 128, 1000.0F, left.data(), right.data()));
    check("rejects missing output buffers", !renderStereo(nullptr, 0, 0, 128, sampleRate, nullptr, right.data()));
  }

  // Empty blocks are valid and clear the caller's buffers.
  {
    std::vector<float> left(16, 1.0F), right(16, 1.0F);
    check("zero-event blocks clear output", renderStereo(nullptr, 0, 0, 16, sampleRate, left.data(), right.data()) && allZero(left, 0, 16) && allZero(right, 0, 16));
    check("zero-length blocks are accepted", renderStereo(nullptr, 0, 0, 0, sampleRate, left.data(), right.data()));
  }

  // Karplus-Strong string voice: deterministic excitation, stereo placement and safe validation.
  {
    PluckedStringVoice voiceA{}, voiceB{};
    std::vector<float> leftA(8192, 0.0F), rightA(8192, 0.0F);
    std::vector<float> leftB(8192, 0.0F), rightB(8192, 0.0F);
    const bool startedA = startPluckedString(voiceA, 110.0F, sampleRate, 0.7F, -1.0F, 42U);
    const bool startedB = startPluckedString(voiceB, 110.0F, sampleRate, 0.7F, -1.0F, 42U);
    check("starts valid Karplus-Strong string", startedA && startedB);
    check("string pitch maps to sample delay", voiceA.delayLength == 436U);
    const double effectiveFrequency =
        static_cast<double>(sampleRate) / static_cast<double>(voiceA.delayLength);
    const double decayTime =
        std::log(0.001) / (effectiveFrequency * std::log(voiceA.damping));
    PluckedStringVoice highVoice{};
    const bool highStarted =
        startPluckedString(highVoice, 440.0F, sampleRate, 0.7F, 0.0F, 42U);
    const double highEffectiveFrequency =
        static_cast<double>(sampleRate) / static_cast<double>(highVoice.delayLength);
    const double highDecayTime =
        std::log(0.001) / (highEffectiveFrequency * std::log(highVoice.damping));
    check("calibrates low-note string decay to two seconds", std::abs(decayTime - 2.0) < 0.02);
    check("compensates feedback for higher pitches",
          highStarted && highVoice.damping > voiceA.damping &&
          std::abs(highDecayTime - 2.0) < 0.02);
    const std::uint32_t previousDelayLength = voiceB.delayLength;
    check("invalid retrigger preserves current voice",
          !startPluckedString(voiceB, 5.0F, sampleRate, 0.5F, 0.0F, 1U) &&
          voiceB.active && voiceB.delayLength == previousDelayLength);
    check("plucked string renders caller buffers", renderPluckedString(voiceA, leftA.size(), leftA.data(), rightA.data()));
    check("plucked string is isolated to selected stereo side", energy(rightA) == 0.0 && energy(leftA) > 0.01);
    check("string output remains finite", std::all_of(leftA.begin(), leftA.end(), [](float v) { return std::isfinite(v); }));
    renderPluckedString(voiceB, leftB.size(), leftB.data(), rightB.data());
    check("same seed produces repeatable pluck", leftA == leftB && rightA == rightB);
    check("rejects null plucked-string output", !renderPluckedString(voiceB, 16, nullptr, rightB.data()));
  }

  // A fully quiet delay line is retired so the bank can reuse its slot.
  {
    PluckedStringVoice voice{};
    std::vector<float> left(200000, 0.0F), right(200000, 0.0F);
    check("starts voice for decay check", startPluckedString(voice, 110.0F, sampleRate, 0.5F, 0.0F, 7U));
    check("renders long decay block", renderPluckedString(voice, left.size(), left.data(), right.data()));
    check("retires voice after its delay line becomes quiet", !voice.active);
  }

  // Fixed-capacity polyphony, deterministic oldest-voice stealing and slot reuse.
  {
    PluckedStringBank bank{};
    bool startedAll = true;
    for (std::size_t i = 0; i < PluckedStringBank::kVoiceCount; ++i) {
      startedAll = triggerPluckedString(
          bank, 196.0F + static_cast<float>(i) * 12.0F, sampleRate,
          0.15F, -1.0F + (2.0F * static_cast<float>(i) / 15.0F),
          static_cast<std::uint32_t>(i + 1U)) && startedAll;
    }
    check("starts all 16 polyphonic string voices", startedAll);
    check("records deterministic voice age", bank.ages[0] == 1U && bank.ages[15] == 16U);
    check("steals oldest voice when bank is full",
          triggerPluckedString(bank, 440.0F, sampleRate, 0.2F, 0.0F, 99U) &&
          bank.ages[0] == 17U && bank.ages[1] == 2U);

    std::vector<float> left(512, 0.0F), right(512, 0.0F);
    PluckedStringBankStats stats{};
    check("renders full stereo polyphonic bank",
          renderPluckedStringBank(bank, left.size(), left.data(), right.data(), &stats));
    check("reports all 16 active voices", stats.renderedVoices == 16U && stats.activeVoices == 16U);
    check("bank output is finite",
          std::all_of(left.begin(), left.end(), [](float v) { return std::isfinite(v); }) &&
          std::all_of(right.begin(), right.end(), [](float v) { return std::isfinite(v); }));
    check("rejects null bank output", !renderPluckedStringBank(bank, 16, nullptr, right.data()));

    std::vector<float> decayLeft(200000, 0.0F), decayRight(200000, 0.0F);
    check("renders bank decay", renderPluckedStringBank(bank, decayLeft.size(), decayLeft.data(), decayRight.data(), &stats));
    check("reports voices retired after decay", stats.activeVoices == 0U);
    check("reuses a retired bank slot", triggerPluckedString(bank, 330.0F, sampleRate, 0.2F, 0.0F, 100U) && bank.ages[0] == 18U);
  }


  // Shared stereo mixer uses the same limiter formula on Android and iOS.
  {
    const float leftA[] = {0.25F, 2.0F, -2.0F, std::numeric_limits<float>::quiet_NaN()};
    const float rightA[] = {0.25F, -2.0F, 2.0F, std::numeric_limits<float>::infinity()};
    const float leftB[] = {0.25F, 2.0F, -2.0F, 0.0F};
    const float rightB[] = {0.25F, -2.0F, 2.0F, 0.0F};
    float interleaved[8]{};
    const bool mixed = music_master::audio::mixStereoWithSoftLimit(
        leftA, rightA, leftB, rightB, 4, interleaved);
    check("shared stereo mixer accepts valid buffers", mixed);
    check("shared limiter bounds positive overload",
          interleaved[2] == 1.0F && interleaved[4] == -1.0F);
    check("shared limiter bounds negative overload",
          interleaved[3] == -1.0F && interleaved[5] == 1.0F);
    check("shared limiter maps non-finite samples to silence",
          interleaved[6] == 0.0F && interleaved[7] == 0.0F);
    check("shared limiter is symmetric",
          music_master::audio::softLimitSample(0.75F) ==
              -music_master::audio::softLimitSample(-0.75F));
    check("shared mixer rejects missing input buffers",
          !music_master::audio::mixStereoWithSoftLimit(
              nullptr, rightA, leftB, rightB, 4, interleaved));
    check("shared mixer accepts an empty block",
          music_master::audio::mixStereoWithSoftLimit(
              nullptr, nullptr, nullptr, nullptr, 0, nullptr));
  }

  std::cout << (failures == 0 ? "All native audio core checks passed.\n" : "Native audio core checks failed: " + std::to_string(failures) + "\n");
  return failures == 0 ? 0 : 1;
}
