# MUSIC MASTER AI — Native Audio Core

A platform-independent C++17 audio-rendering core. It is built and tested separately from React Native so that DSP and sample-timing contracts can be verified before wiring them into Android/iOS audio callbacks.

## Current scope

- Sample-frame-based note scheduling (no millisecond timers).
- Polyphonic stereo block rendering into caller-owned buffers.
- Equal-power pan from hard-left to hard-right.
- Attack and release envelopes for scheduled oscillator events.
- Deterministic output for adjacent blocks, with phase derived from absolute event time.
- No allocation in render functions; the final mixer/limiter owns headroom management.
- A deterministic Karplus–Strong plucked-string model with fixed delay-line storage.
- A fixed-capacity 16-voice plucked-string bank with deterministic oldest-voice stealing.
- Pitch-compensated Karplus–Strong feedback calibrated to an approximately 2-second -60 dB decay across the supported pitch range.
- Automatic voice retirement after the complete delay line remains below the silence threshold.
- A 16-voice electronic synthesizer with sample-accurate note-on/note-off, 5 ms attack and 70 ms release.
- Sine, triangle, polyBLEP saw and polyBLEP square oscillators for electronic practice instruments.
- A separate bounded 64-command SPSC queue for electronic notes.
- A sample-frame realtime plucked-string engine with a bounded 64-command SPSC queue.
- Stable pluck voice IDs with sample-frame note-off commands and allocation-free linear release envelopes.
- Exact block-boundary scheduling; commands submitted during a callback are deferred to the next callback.
- Explicit single-producer/single-consumer threading contract and bounded queue overflow behavior.

The realtime engine does not create an operating-system audio stream. It provides the allocation-free C++ block renderer that a future Oboe (Android) or AudioUnit (iOS) callback can call directly.

The electronic oscillator engine is designed for low-latency practice, not as a full sample-based piano library. The string model is foundational and is not yet a production guitar/bass preset. Pickup/body modelling, string coupling, velocity layers, per-string controls and native device output remain future work.

**Playback integration status:** the Android Oboe callback now mixes the string renderer and electronic synthesizer through the C++ Turbo Native Module. Existing lessons still use Expo Audio while lesson-note scheduling is migrated and physical-device tests are completed. iOS still needs an AudioUnit provider.

## Build and test

```sh
cmake -S native/audio-core -B build/native-audio-core -DCMAKE_BUILD_TYPE=Release
cmake --build build/native-audio-core --parallel
ctest --test-dir build/native-audio-core --output-on-failure
```

## API

- `renderStereo(...)` renders sample-frame-timed oscillator events into a cleared stereo block.
- `startPluckedString(...)` initializes one deterministic Karplus–Strong voice.
- `renderPluckedString(...)` adds one voice to caller-owned stereo buffers.
- `triggerPluckedString(...)` claims a free voice in the fixed bank, or steals the oldest voice when all 16 slots are active.
- `renderPluckedStringBank(...)` adds every active voice to caller-owned stereo buffers and optionally reports voice counts.
- `RealtimePluckedStringEngine::schedulePluck(...)` queues a sample-frame-timed command from the single control producer.
- `RealtimePluckedStringEngine::schedulePluckRelease(...)` releases the matching plucked-string voice at an exact sample frame.
- `RealtimeElectronicSynth::scheduleNoteOn(...)` and `scheduleNoteOff(...)` queue sample-frame-timed electronic key events.
- `RealtimeElectronicSynth::renderBlock(...)` renders up to 16 electronic voices into fixed stereo buffers.
- `RealtimePluckedStringEngine::renderBlock(...)` consumes queued commands and mixes the next stereo block on the audio thread.
- `RealtimePluckedStringEngine::currentFrame()` exposes the last completed audio block boundary atomically.

The realtime render path uses fixed storage, an SPSC command queue built from lock-free 32-bit atomics (including on 32-bit Android targets), and caller-owned output buffers. It does not allocate memory, acquire mutexes, log, or call JavaScript from the audio thread.


## React Native Turbo Native Module contract

The app now contains `specs/NativeMusicMasterAudio.ts` and the Codegen
configuration for a control-plane Turbo Native Module named
`MusicMasterAudio`. The bridge submits note commands and reads status; it is
not intended to shuttle PCM buffers across the JS boundary.

The TypeScript adapter in `src/lib/nativeAudio.ts` is deliberately optional:
until a platform provider is registered, it reports `available: false` and
rejects playback requests rather than replacing the existing Expo audio path.
The Android build pipeline runs Codegen and verifies that the generated
`MusicMasterAudioSpec` is present.

The JS bridge validates safe-integer sample positions, frequency, gain, pan,
seed, sample rate and buffer size before invoking native code. These checks are
not a substitute for native validation; the C++ implementation must validate
the same values again at the boundary.


## Android Oboe output integration

The Android native layer now contains an Oboe output stream and a React Native
0.88 C++ Turbo Native Module implementation. An Expo config plugin patches the
generated Android project, links the Oboe Prefab package, wires the shared
C++ core into the appmodules target, and registers `MusicMasterAudio` from
`OnLoad.cpp`.

The Oboe callback renders fixed-size stereo blocks into preallocated arrays,
then interleaves float samples into the device buffer. Stream creation and
teardown happen on the control thread; the callback does not allocate memory,
lock a mutex, log, or cross the JS bridge. Exclusive low-latency mode is
attempted first, with shared-mode fallback. Interactive output requests
`Usage::Game` and 48 kHz where supported; the stream buffer is held around two
device bursts to balance touch response with underrun resistance.

This integration is Android-only at this stage. iOS still reports the native
module unavailable and continues using the existing Expo Audio renderer.
Physical-device latency, route changes, Bluetooth behavior, and prolonged
stress tests remain required before making this the default playback path.


## Electronic practice synthesizer

The Android native output mixes the plucked-string engine with a separate
16-voice electronic engine. The electronic engine supports sample-accurate
note-on and note-off events, sine/triangle/saw/square oscillators, equal-power
stereo pan and bounded attack/release envelopes. Both engines use preallocated
storage and 64-command SPSC queues. Note releases are explicit so a cancelled
touch or a fast screen change can stop a held key rather than leaving a stuck
tone.

The Android Oboe callback combines both fixed-buffer outputs before a soft
limiter. It requests low-latency, exclusive output first and falls back to
shared output when exclusive mode is unavailable. The stream buffer is tuned
around two device bursts; the actual frame count is reported by the stream.
The displayed buffer duration is not a measurement of total speaker latency.

The interactive keyboard also samples Oboe's `calculateLatencyMillis()` estimate and `getXRunCount()` about once per second from the control/UI thread, never from the realtime callback. The latency figure is an estimate based on stream timestamps, not a guaranteed acoustic measurement at the phone speaker or a Bluetooth endpoint. The xrun counter is reported as unavailable when the active Oboe backend does not support it; zero is never substituted for an unsupported reading.

The interactive electronic-keyboard screen is available from the global
quick-access menu. On iOS, the native AudioUnit provider has not yet been
implemented; existing lesson playback remains available through the existing
Expo Audio path.


The JavaScript bridge exposes electronic note-on and note-off commands. It
validates sample-frame positions, voice IDs, pitch, gain, pan and waveform
before passing commands to native code. PCM buffers do not cross the bridge.
The Android practice keyboard requests a 48 kHz low-latency stream and tunes
its buffer around two device bursts. The reported buffer duration is not a
measurement of end-to-end speaker latency.


## Realtime callback cost reduction

The synth computes oscillator step coefficients and equal-power pan gains on
the control producer when a note is queued. The audio callback therefore does
not call sine/cosine to start notes or calculate pan for every voice on every
block. Attack/release frame counts are computed once when the engine is
created. Oscillator recurrence drift is corrected with a small Newton step
instead of a square-root/division operation. The callback remains fixed-memory
and allocation-free.
