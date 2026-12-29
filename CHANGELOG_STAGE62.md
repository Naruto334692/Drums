# Stage 62 — AudioFlinger per-track underrun telemetry

## Added
- Added a parser for Android AudioFlinger dumpsys output.
- The smoke report now stores active AudioTrack buffer size, frames-ready value, per-track underrun frames, underrun milliseconds, flushed frames, and reported track latency.
- The separate Normal mixer raw partial/empty counters are retained under distinct names and are not treated as a substitute for per-track underrun frames.
- Missing AudioFlinger fields remain null/empty rather than being fabricated as zero.
- Added parser regression tests for one track, multiple tracks, missing output, 48 kHz conversion, and separate fast-track counters.

## Interpretation
- AudioTrack Underruns is reported as a frame count in the AOSP dump implementation, not as a count of individual underrun events.
- At 48 kHz, 256 underrun frames correspond to approximately 5.33 ms.
- The diagnostics are observability only; no buffer-size tuning or physical-device performance claim is made in this stage.
