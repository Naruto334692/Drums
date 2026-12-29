# Stage 61 — Oboe callback health diagnostics

## Added
- Added lock-free 32-bit atomic counters for Oboe callback invocations, successfully processed frames, fallback-silence frames, callback failures, and stream errors.
- Counters reset when a new native stream preparation begins and remain readable after stop/error until the next preparation.
- Exposed the counters through the TurboModule Codegen contract and TypeScript diagnostics adapter.
- Added compact local-only counters to the electronic keyboard diagnostics panel.
- Extended runtime and static checks, including compatibility when a bridge does not yet expose the optional counters.

## Realtime constraints
- The callback uses only relaxed atomic increments and the existing buffer fill/render/mix operations; no logging, allocation, file I/O, waits, or mutexes were added.
- `std::atomic<std::uint32_t>::is_always_lock_free` is asserted at compile time so the counters cannot silently use a hidden lock on a supported Android ABI.
- The 32-bit cumulative counters wrap modulo 2^32; they are session-local and reset at the next `prepare()`.
- `silenceFrames` counts only frames explicitly zero-filled after a callback failure; it is not a measurement of ordinary intentional musical silence.
- `processedFrames` counts successful software rendering/mixing, not proof that the device emitted an audible signal.
- These counters measure software callback health, not acoustic latency.

## Android emulator verification
- The smoke-test route now refreshes callback-health counters after each note transition without re-enabling periodic UI polling.
- The smoke report records callback invocations, successfully processed frames, fallback-silence frames, callback failures, and stream errors.
- The emulator smoke passes only when callback and processed-frame counters are positive and all silence/error counters remain zero.
