# MUSIC MASTER AI — Native Audio Core

A small, platform-independent C++17 audio-rendering core. It is intentionally built and tested separately from React Native so that the DSP and sample-timing contract can be verified before wiring it into the Android/iOS audio callbacks.

## Current scope

- Sample-frame-based note scheduling (no millisecond timers).
- Polyphonic stereo block rendering into caller-owned buffers.
- Equal-power pan from hard-left to hard-right.
- Attack and release envelopes to reduce clicks at note boundaries.
- Deterministic output for adjacent blocks, with phase derived from absolute event time.
- No allocation and no clipping in the render function; the final mixer/limiter owns headroom management.
- Invalid events are skipped and counted; invalid block arguments fail explicitly.\n- A deterministic Karplus–Strong plucked-string voice with fixed caller-owned delay-line storage, stereo pan, and no render-time allocation.

This library is **not yet connected to app playback**. The app still uses its existing TypeScript renderer and Expo audio path. The next integration stage is a React Native 0.88 Turbo Native Module and platform audio backends (Android and iOS), with the existing renderer kept as a fallback until device tests pass.

## Plucked-string voice\n\n`startPluckedString(...)` initializes a deterministic, fixed-storage Karplus–Strong voice for guitar/bass-like plucks. `renderPluckedString(...)` adds the next samples to caller-owned stereo buffers without clearing them or allocating memory. It is a foundational model, not yet a production instrument preset; pickup/body convolution, string coupling, velocity layers and native device output remain future work.\n\n## Build and test

```sh
cmake -S native/audio-core -B build/native-audio-core -DCMAKE_BUILD_TYPE=Release
cmake --build build/native-audio-core --parallel
ctest --test-dir build/native-audio-core --output-on-failure
```

## API

`music_master::audio::renderStereo(...)` renders a single block using absolute sample-frame positions. Pass the same event list and an increasing `blockStartFrame` for successive audio callback blocks.
