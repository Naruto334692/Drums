#pragma once

#include <array>
#include <atomic>
#include <cstddef>
#include <cstdint>

namespace music_master::audio {

enum class SynthWaveform : std::uint8_t {
  Sine = 0,
  Triangle = 1,
  Saw = 2,
  Square = 3,
};

struct RealtimeSynthStats {
  std::uint32_t notesStarted{0};
  std::uint32_t notesReleased{0};
  std::uint32_t commandsRejected{0};
  std::uint32_t activeVoices{0};
};

/**
 * Sample-accurate, polyphonic electronic instrument engine.
 *
 * The control thread submits bounded note-on/note-off events to an SPSC queue.
 * The Oboe/AudioUnit callback renders fixed-size stereo blocks without heap
 * allocation, locks, logging, file I/O or calls into JavaScript.
 *
 * The oscillator set is intentionally light for practice instruments:
 * sine, triangle, polyBLEP-corrected saw and polyBLEP-corrected square.
 */
class RealtimeElectronicSynth final {
 public:
  static constexpr std::size_t kCommandCapacity = 64;
  static constexpr std::size_t kVoiceCount = 16;

  explicit RealtimeElectronicSynth(
      float sampleRate = 48000.0F,
      std::uint64_t startFrame = 0) noexcept;

  bool scheduleNoteOn(
      std::uint64_t startFrame,
      std::uint32_t voiceId,
      float frequencyHz,
      float gain,
      float pan,
      SynthWaveform waveform) noexcept;

  bool scheduleNoteOff(
      std::uint64_t startFrame,
      std::uint32_t voiceId) noexcept;

  bool renderBlock(
      std::size_t frameCount,
      float* outputLeft,
      float* outputRight,
      RealtimeSynthStats* stats = nullptr) noexcept;

  std::uint64_t currentFrame() const noexcept;
  bool isValid() const noexcept { return valid_; }

 private:
  enum class CommandType : std::uint8_t {
    NoteOn = 0,
    NoteOff = 1,
  };

  struct Command {
    std::uint64_t startFrame{0};
    std::uint32_t voiceId{0};
    float frequencyHz{440.0F};
    float gain{0.25F};
    float pan{0.0F};
    float phaseStep{0.0F};
    float stepSine{0.0F};
    float stepCosine{1.0F};
    float leftPan{0.70710678F};
    float rightPan{0.70710678F};
    SynthWaveform waveform{SynthWaveform::Sine};
    CommandType type{CommandType::NoteOn};
  };

  struct Voice {
    bool active{false};
    bool releasing{false};
    std::uint32_t voiceId{0};
    std::uint64_t age{0};
    float phase{0.0F};
    float phaseStep{0.0F};
    float sine{0.0F};
    float cosine{1.0F};
    float stepSine{0.0F};
    float stepCosine{1.0F};
    float gain{0.25F};
    float pan{0.0F};
    float leftPan{0.70710678F};
    float rightPan{0.70710678F};
    float releaseStartLevel{0.0F};
    SynthWaveform waveform{SynthWaveform::Sine};
    std::uint32_t attackFrames{1};
    std::uint32_t attackPosition{0};
    std::uint32_t releaseFrames{1};
    std::uint32_t releasePosition{0};
    std::uint32_t oscillatorCounter{0};
  };

  bool enqueue(const Command& command) noexcept;
  bool startVoice(const Command& command) noexcept;
  bool releaseVoice(std::uint32_t voiceId) noexcept;
  void renderSegment(
      std::size_t frameCount,
      float* outputLeft,
      float* outputRight) noexcept;
  static float polyBlep(float phase, float phaseStep) noexcept;
  static float oscillatorSample(const Voice& voice) noexcept;
  static float currentEnvelope(const Voice& voice) noexcept;

  bool valid_{false};
  float sampleRate_{48000.0F};
  std::uint64_t nextFrame_{0};

  std::atomic<std::uint32_t> publishedFrameSequence_{0};
  std::atomic<std::uint32_t> publishedFrameLow_{0};
  std::atomic<std::uint32_t> publishedFrameHigh_{0};

  std::array<Command, kCommandCapacity> commands_{};
  std::atomic<std::uint32_t> writeIndex_{0};
  std::atomic<std::uint32_t> readIndex_{0};

  // Producer-thread-only state (one JS/control producer).
  bool hasScheduledFrame_{false};
  std::uint64_t lastScheduledFrame_{0};

  // Audio-thread-only state.
  std::array<Voice, kVoiceCount> voices_{};
  std::uint32_t attackFrames_{1};
  std::uint32_t releaseFrames_{1};
  std::uint64_t nextAge_{1};
};

}  // namespace music_master::audio
