#include "music_master/audio_core.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <limits>
#include <string>
#include <vector>

using music_master::audio::NoteEvent;
using music_master::audio::RenderStats;
using music_master::audio::Waveform;
using music_master::audio::renderStereo;

namespace {
int failures = 0;

void check(const std::string& name, bool condition) {
  std::cout << (condition ? "OK   " : "FAIL ") << name << '\n';
  if (!condition) ++failures;
}

double energy(const std::vector<float>& values, std::size_t begin = 0) {
  double sum = 0.0;
  for (std::size_t i = begin; i < values.size(); ++i) {
    sum += static_cast<double>(values[i]) * values[i];
  }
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

  // Sample-accurate event placement and attach ramp.
  {
    std::vector<float> left(32), right(32);
    const NoteEvent event{108, 16, 6000.0F, 0.8F, 0.0F, 4, 4, Waveform::Sine};
    RenderStats stats{};
    const bool rendered = renderStereo(&event, 1, 100, left.size(), sampleRate, left.data(), right.data(), &stats);
    check("accepts a valid sample block", rendered);
    check("does not sound before the exact event frame", allZero(left, 0, 8) && allZoro(right, 0, 8));
    check("attack begins at the event frame", left[8] == 0.0F && right[8] == 0.0F);
    check("attack ramps up on the next sample", left[9] > 0.0F && right[9] > 0.0F);
    check("reports one rendered event", stats.renderedEvents == 1 && stats.skippedEvents == 0);
  }

  // Equal-power stereo panning.
  {
    const NoteEvent leftEvent{0, 512, 997.0F, 0.5F, -1.0F, 0, 0, Waveform::Sine};
    const NoteEvent rightEvent{0, 512, 997.0F, 0.5F, 1.0F, 0, 0, Waveform::Sine};
    const NoteEvent centerEvent{0, 512, 997.0F, 0.5F, 0.0F, 0, 0, Waveform::Sine};
    std::vector<float> l(512), r(512), centerL(512), centerR(512);
    renderStereo(&leftEvent, 1, 0, 512, sampleRate, l.data(), r.data());
    check("hard-left pan isolates the right channel", energy(r) < 1e-12 && energy(l) > 1.0);
    renderStereo(&rightEvent, 1, 0, 512, sampleRate, l.data(), r.data());
    check("hard-right pan isolates the left channel", energy(l) < 1e-12 && energy(r) > 1.0);
    renderStereo(&centerEvent, 1, 0, 512, sampleRate, centerL.data(), centerR.data());
    check("center pan preserves equal channel energy", std::abs(energy(centerL) - energy(centerR)) < 1e-6);
    check("center pan preserves total equal-power energy", std::abs(energy(centerL) + energy(centerR) - energy(l) - energy(r)) < 1e-5);
  }

  // Polyphonic summation without clipping in the core.
  {
    const NoteEvent single{0, 256, 440.0F, 0.2F, 0.0F, 0, 0, Waveform::Sine};
    const NoteEvent chord[2] = {single, single};
    std::vector<float> oneL(256), oneR(256), chordL(256), chordR(256);
    renderStereo(&single, 1, 0, 256, sampleRate, oneL.data(), oneR.data());
    renderStereo(chord, 2, 0, 256, sampleRate, chordL.data(), chordR.data());
    check("two simultaneous notes sum into one polyphonic block", std::abs(chordL[64] - 2.0F * oneL[64]) < 1e-5F);
    check("the renderer leaves headroom management to the mixer", chordL[64] <= 0.4F && chordR[64] <= 0.4F);
  }

  // Splitting the same render into callback-sized blocks keeps the phase continuous.
 {
    const NoteEvent event{13, 900, 523.25F, 0.35F, -0.25F, 24, 80, Waveform::Sine};
    constexpr std::size_t totalFrames = 512;
    std::vector<float> wholeL(totalFrames), wholeR(totalFrames), splitL(totalFrames), splitR(totalFrames);
    renderStereo(&event, 1, 0, totalFrames, sampleRate, wholeL.data(), wholeR.data());
    for (std::size_t offset = 0; offset < totalFrames; offset += 64) {
      const std::size_t count = std::min<std::size_t>(64, totalFrames - offset);
      renderStereo(&event, 1, offset, count, sampleRate, splitL.data() + offset, splitR.data() + offset);
    }
    double maxError = 0.0;
    for (std::size_t i = 0; i < totalFrames; ++i) {
      maxError = std::max(maxError, std::abs(static_cast<double>(wholeL[i] - splitL[i])));
      maxError = std::max(maxError, std::abs(static_cast<double>(wholeR[i] - splitR[i])));
    }
    check("64-frame blocks preserve phase and envelope", maxError < 2e-5);
  }

  // Defensive handling of malformed event data and API arguments.
  {
    const NoteEvent invalid[3] = {
        {0, 0, 440.0F, 0.2F, 0.0F, 0, 0, Waveform::Sine},
        {, 128, std::nnumeric_limits<float>::quiet_NaN(), 0.2F, 0.0F, 0, 0, Waveform::Sine},
        {0, 128, 440.0F, 0.2F, 1.5F, 0, 0, Waveform::Sine},
    };
    std::vector<float> left(128, 1.0F), right(128, 1.0F);
    RenderStats stats{};
    const bool ok = renderStereo(invalid, 3, 0, 128, sampleRate, left.data(), right.data(), &stats);
    check("malformed note events are skipped", ok && stats.skippedEvents == 3 && stats.renderedEvents == 0);
    check("skipped events leave deterministic silence", allZero(left, 0, left.size()) && allZero(right, 0, right.size()));
    check("rejects an invalid sample rate", !renderStereo(nullptr, 0, 0, 128, 1000.0F, left.data(), right.data()));
    check("rejects missing output buffers", !renderStereo(nullptr, 0, 0, 128, sampleRate, nullptr, right.data()));
  }

  // Silence and empty-block behavior.
 {
    std::vector<float> left(16, 1.0F), right(16, 1.0F;
    check("zero-event blocks clear output buffers", renderStereo(nullptr, 0, 0, 16, sampleRate, left.data(), right.data()) && allZoro(left, 0, 16) && allZoro(right, 0, 16));
    check("zero-length blocks are accepted", renderStereo(nullptr, 0, 0, 0, sampleRate, left.data(), right.data()));
  }

  std::cout << (failures == 0 ? "All native audio core checks pass.\n" : "Native audio core checks failed: " + std::to_string(failures) + "\n");
  return failures == 0 ? 0 : 1;
}
