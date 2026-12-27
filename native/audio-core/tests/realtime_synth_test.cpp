#include "music_master/realtime_synth.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <string>
#include <vector>

using music_master::audio::RealtimeElectronicSynth;
using music_master::audio::RealtimeSynthStats;
using music_master::audio::SynthWaveform;

namespace {
int failures = 0;

void check(const std::string& name, bool condition) {
  std::cout << (condition ? "OK   " : "FAIL ") << name << '\n';
  if (!condition) {
    ++failures;
  }
}

double energy(
    const std::vector<float>& values,
    std::size_t begin,
    std::size_t end) {
  double sum = 0.0;
  for (std::size_t i = begin; i < end; ++i) {
    sum += static_cast<double>(values[i]) * values[i];
  }
  return sum;
}

bool allZero(
    const std::vector<float>& values,
    std::size_t begin,
    std::size_t end) {
  return std::all_of(
      values.begin() + static_cast<std::ptrdiff_t>(begin),
      values.begin() + static_cast<std::ptrdiff_t>(end),
      [](float value) { return value == 0.0F; });
}

bool allFinite(const std::vector<float>& values) {
  return std::all_of(
      values.begin(), values.end(),
      [](float value) { return std::isfinite(value); });
}
}  // namespace

int main() {
  constexpr float sampleRate = 48000.0F;

  // Note-on is aligned to an absolute sample frame and hard-left remains isolated.
  {
    RealtimeElectronicSynth synth(sampleRate);
    std::vector<float> left(256, 1.0F);
    std::vector<float> right(256, 1.0F);
    RealtimeSynthStats stats{};

    check("accepts sample-accurate sine note-on",
          synth.scheduleNoteOn(32, 10U, 440.0F, 0.45F, -1.0F, SynthWaveform::Sine));
    check("renders native synth block",
          synth.renderBlock(left.size(), left.data(), right.data(), &stats));
    check("silence is preserved before note-on",
          allZero(left, 0, 32) && allZero(right, 0, 32));
    check("attack starts exactly at requested frame",
          left[32] == 0.0F && energy(left, 33, 256) > 0.001);
    check("hard-left tone isolates right channel",
          energy(right, 0, right.size()) == 0.0);
    check("reports active note",
          stats.notesStarted == 1U && stats.activeVoices == 1U);
    check("publishes completed block frame", synth.currentFrame() == 256U);
  }

  // Interactive controls can queue at the latest completed audio frame without an extra fixed lookahead.
  {
    RealtimeElectronicSynth synth(sampleRate);
    std::vector<float> left(128), right(128);
    const std::uint64_t currentFrame = synth.currentFrame();
    check("accepts note-on at the current completed frame",
          currentFrame == 0U && synth.scheduleNoteOn(
              currentFrame, 11U, 440.0F, 0.35F, 0.0F, SynthWaveform::Sine));
    check("renders an immediate note command in the first callback",
          synth.renderBlock(left.size(), left.data(), right.data()));
    check("immediate note starts without a deliberately added 64-frame lead",
          left[0] == 0.0F && energy(left, 1, left.size()) > 0.001);
  }

  // Every waveform is finite and produces a usable signal.
  {
    const SynthWaveform waveforms[] = {
        SynthWaveform::Sine,
        SynthWaveform::Triangle,
        SynthWaveform::Saw,
        SynthWaveform::Square,
    };
    bool allStarted = true;
    bool allRendered = true;
    bool allAudible = true;
    bool allFiniteOutput = true;

    for (std::size_t i = 0; i < 4U; ++i) {
      RealtimeElectronicSynth synth(sampleRate);
      std::vector<float> left(1024), right(1024);
      allStarted = synth.scheduleNoteOn(
          0, static_cast<std::uint32_t>(i + 1U),
          220.0F + static_cast<float>(i) * 55.0F,
          0.35F, 0.0F, waveforms[i]) && allStarted;
      allRendered = synth.renderBlock(
          left.size(), left.data(), right.data()) && allRendered;
      allAudible = energy(left, 0, left.size()) > 0.001 && allAudible;
      allFiniteOutput = allFinite(left) && allFinite(right) && allFiniteOutput;
    }
    check("starts sine, triangle, saw and square oscillators", allStarted);
    check("renders all four oscillator types", allRendered);
    check("all oscillator types generate sound", allAudible);
    check("all oscillator outputs remain finite", allFiniteOutput);
  }

  // Note-off uses a bounded release envelope and retires the voice.
  {
    RealtimeElectronicSynth synth(sampleRate);
    std::vector<float> attackLeft(256), attackRight(256);
    std::vector<float> releaseLeft(4096), releaseRight(4096);
    RealtimeSynthStats stats{};

    check("queues note-on before note-off",
          synth.scheduleNoteOn(0, 42U, 330.0F, 0.5F, 0.15F, SynthWaveform::Triangle) &&
          synth.scheduleNoteOff(256, 42U));
    check("renders held note", synth.renderBlock(
        attackLeft.size(), attackLeft.data(), attackRight.data(), &stats));
    check("held note remains active before release",
          stats.activeVoices == 1U);
    check("renders release tail", synth.renderBlock(
        releaseLeft.size(), releaseLeft.data(), releaseRight.data(), &stats));
    check("release begins with audible energy",
          energy(releaseLeft, 0, 512) > 0.001);
    check("release decays toward silence",
          energy(releaseLeft, 3000, 4096) < energy(releaseLeft, 0, 512) * 0.02);
    check("released note is retired",
          stats.notesReleased == 1U && stats.activeVoices == 0U);
  }

  // Different callback sizes produce the same samples and note timing.
  {
    RealtimeElectronicSynth whole(sampleRate);
    RealtimeElectronicSynth split(sampleRate);
    constexpr std::size_t totalFrames = 1024;
    std::vector<float> wholeLeft(totalFrames), wholeRight(totalFrames);
    std::vector<float> splitLeft(totalFrames), splitRight(totalFrames);

    const bool queuedWhole =
        whole.scheduleNoteOn(17, 7U, 523.25F, 0.3F, -0.2F, SynthWaveform::Saw) &&
        whole.scheduleNoteOff(500, 7U);
    const bool queuedSplit =
        split.scheduleNoteOn(17, 7U, 523.25F, 0.3F, -0.2F, SynthWaveform::Saw) &&
        split.scheduleNoteOff(500, 7U);
    check("queues identical note timeline", queuedWhole && queuedSplit);
    check("renders one 1024-frame block",
          whole.renderBlock(totalFrames, wholeLeft.data(), wholeRight.data()));

    bool splitOk = true;
    for (std::size_t offset = 0; offset < totalFrames; offset += 64U) {
      splitOk = split.renderBlock(
          64U, splitLeft.data() + offset, splitRight.data() + offset) && splitOk;
    }
    check("renders sixteen 64-frame callbacks", splitOk);

    double maxError = 0.0;
    for (std::size_t i = 0; i < totalFrames; ++i) {
      maxError = std::max(maxError,
          std::abs(static_cast<double>(wholeLeft[i] - splitLeft[i])));
      maxError = std::max(maxError,
          std::abs(static_cast<double>(wholeRight[i] - splitRight[i])));
    }
    check("callback block size does not shift audio timing",
          maxError < 1.0e-6);
  }

  // Polyphony stays bounded and full queues reject rather than allocate.
  {
    RealtimeElectronicSynth synth(sampleRate);
    bool allQueued = true;
    for (std::uint32_t i = 0; i < 17U; ++i) {
      allQueued = synth.scheduleNoteOn(
          0, i + 1U, 220.0F + static_cast<float>(i) * 15.0F,
          0.08F, 0.0F, SynthWaveform::Sine) && allQueued;
    }
    std::vector<float> left(128), right(128);
    RealtimeSynthStats stats{};
    check("queues seventeen note-ons", allQueued);
    check("renders fixed polyphonic voice bank",
          synth.renderBlock(left.size(), left.data(), right.data(), &stats));
    check("limits active synthesizer voices to sixteen",
          stats.notesStarted == 17U && stats.activeVoices == 16U);

    RealtimeElectronicSynth full(sampleRate);
    bool filled = true;
    for (std::uint32_t i = 0; i < RealtimeElectronicSynth::kCommandCapacity; ++i) {
      filled = full.scheduleNoteOn(
          0, i, 440.0F, 0.1F, 0.0F, SynthWaveform::Sine) && filled;
    }
    check("fills the fixed 64-command queue", filled);
    check("rejects queue overflow without allocation",
          !full.scheduleNoteOn(0, 1000U, 440.0F, 0.1F, 0.0F, SynthWaveform::Sine));
  }

  // Releasing one tone in a chord must leave the other voices sounding.
  {
    RealtimeElectronicSynth synth(sampleRate);
    std::vector<float> chordLeft(256), chordRight(256);
    RealtimeSynthStats stats{};

    const bool queuedChord =
        synth.scheduleNoteOn(0, 101U, 261.63F, 0.20F, -0.25F, SynthWaveform::Sine) &&
        synth.scheduleNoteOn(0, 102U, 329.63F, 0.20F, 0.0F, SynthWaveform::Triangle) &&
        synth.scheduleNoteOn(0, 103U, 392.00F, 0.20F, 0.25F, SynthWaveform::Saw);
    check("queues three simultaneous chord notes", queuedChord);
    check("renders simultaneous chord", synth.renderBlock(
        chordLeft.size(), chordLeft.data(), chordRight.data(), &stats));
    check("all three chord voices become active",
          stats.notesStarted == 3U && stats.activeVoices == 3U);

    const std::uint64_t firstReleaseFrame = synth.currentFrame();
    check("queues note-off for only the middle chord voice",
          synth.scheduleNoteOff(firstReleaseFrame, 102U));
    std::vector<float> partialLeft(4096), partialRight(4096);
    check("renders chord while one voice releases", synth.renderBlock(
        partialLeft.size(), partialLeft.data(), partialRight.data(), &stats));
    check("releasing one chord note preserves the other two voices",
          stats.notesReleased == 1U && stats.activeVoices == 2U);
    check("remaining chord voices continue producing audio",
          energy(partialLeft, 2048, partialLeft.size()) > 0.001);

    const std::uint64_t finalReleaseFrame = synth.currentFrame();
    check("queues note-off for both remaining chord voices",
          synth.scheduleNoteOff(finalReleaseFrame, 101U) &&
          synth.scheduleNoteOff(finalReleaseFrame, 103U));
    std::vector<float> finalLeft(4096), finalRight(4096);
    check("renders final chord releases", synth.renderBlock(
        finalLeft.size(), finalLeft.data(), finalRight.data(), &stats));
    check("all chord voices retire after their own note-offs",
          stats.notesReleased == 2U && stats.activeVoices == 0U);
  }

  // Unfavourable inputs and event order are rejected explicitly.
  {
    RealtimeElectronicSynth synth(sampleRate);
    check("rejects decreasing event frame",
          synth.scheduleNoteOn(100, 1U, 440.0F, 0.2F, 0.0F, SynthWaveform::Sine) &&
          !synth.scheduleNoteOff(99, 1U));
    check("rejects frequency below supported range",
          !synth.scheduleNoteOn(101, 2U, 5.0F, 0.2F, 0.0F, SynthWaveform::Sine));
    check("rejects frequency above supported range",
          !synth.scheduleNoteOn(101, 2U, 22000.0F, 0.2F, 0.0F, SynthWaveform::Sine));
    check("rejects invalid gain and pan",
          !synth.scheduleNoteOn(101, 2U, 440.0F, 2.1F, 0.0F, SynthWaveform::Sine) &&
          !synth.scheduleNoteOn(101, 2U, 440.0F, 0.2F, 1.1F, SynthWaveform::Sine));
    check("rejects unknown waveform",
          !synth.scheduleNoteOn(
              101, 2U, 440.0F, 0.2F, 0.0F,
              static_cast<SynthWaveform>(99U)));

    std::vector<float> left(32), right(32);
    RealtimeElectronicSynth invalid(100.0F);
    check("rejects invalid sample-rate engine",
          !invalid.isValid() && !invalid.renderBlock(32, left.data(), right.data()));
    check("rejects null render buffers",
          !synth.renderBlock(32, nullptr, right.data()));
  }

  std::cout << (failures == 0
      ? "All real-time electronic synth checks passed.\n"
      : "Real-time electronic synth checks failed: " +
          std::to_string(failures) + "\n");
  return failures == 0 ? 0 : 1;
}
