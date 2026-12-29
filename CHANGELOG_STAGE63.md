# Stage 63 — Oboe stream configuration telemetry

- Expose the requested callback buffer size separately from the stream's effective buffer size.
- Capture Oboe's `getFramesPerBurst()` and `getBufferCapacityInFrames()` values after a successful stream start.
- Surface these control-thread diagnostics through the native TurboModule and TypeScript status snapshot.
- Display requested size, hardware burst size, and buffer capacity on the electronic keyboard diagnostics panel.
- Add the values to the Android Emulator smoke report so the 128-frame request versus the effective buffer can be explained with measured device data.
- Keep the existing two-burst buffer policy unchanged; this stage adds observability only and does not tune the audio buffer.

Validation is pending in GitHub Actions after this change is attached to the active feature branch.
