#!/usr/bin/env python3
"""Unit checks for the Android Oboe smoke report parser and acceptance gate."""
from __future__ import annotations

import importlib.util
from pathlib import Path

SCRIPT = Path(__file__).with_name("android-emulator-audio-smoke.py")
SPEC = importlib.util.spec_from_file_location("android_emulator_audio_smoke", SCRIPT)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError(f"Unable to load smoke script: {SCRIPT}")
SMOKE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SMOKE)

VALID_STATUS = """
НАТИВНЫЙ АУДИОПОТОК АКТИВЕН
Частота 48000 Гц · активных голосов 0 · буфер 1920 кадров (40.0 мс)
Оценка задержки Oboe: 106.6 мс · срывов буфера: 0 · запрошено 128 кадров · framesPerBurst 960 · capacity 4360 кадров · адаптация буфера AAudio: доступна
callback: 4787 · обработано кадров: 2388480
кадров аварийной тишины: 0 · ошибок callback: 0 · ошибок потока: 0
"""

buffer = SMOKE.read_stream_buffer_diagnostics(VALID_STATUS)
health = SMOKE.read_callback_health(VALID_STATUS)
assert buffer == {
    "applied_buffer_frames": 1920,
    "requested_buffer_frames": 128,
    "frames_per_burst": 960,
    "buffer_capacity_frames": 4360,
    "buffer_tuner_available": True,
}, buffer
assert health == {
    "callback_count": 4787,
    "processed_frames": 2388480,
    "silence_frames": 0,
    "callback_failures": 0,
    "stream_errors": 0,
}, health
assert SMOKE.has_complete_stream_diagnostics(buffer, health)

# A partial viewport must not be accepted just because lower rows are visible.
partial_status = VALID_STATUS.replace(
    "Частота 48000 Гц · активных голосов 0 · буфер 1920 кадров (40.0 мс)\n", ""
)
partial_buffer = SMOKE.read_stream_buffer_diagnostics(partial_status)
assert partial_buffer["applied_buffer_frames"] is None
assert not SMOKE.has_complete_stream_diagnostics(
    partial_buffer, SMOKE.read_callback_health(partial_status)
)

# An applied buffer beyond the reported stream capacity is invalid.
oversized = VALID_STATUS.replace("буфер 1920 кадров", "буфер 5000 кадров")
assert not SMOKE.has_complete_stream_diagnostics(
    SMOKE.read_stream_buffer_diagnostics(oversized),
    SMOKE.read_callback_health(oversized),
)

# Any callback underrun/failure or missing callback metric must remain a failure.
bad_callback = VALID_STATUS.replace("ошибок callback: 0", "ошибок callback: 1")
assert not SMOKE.has_complete_stream_diagnostics(
    SMOKE.read_stream_buffer_diagnostics(bad_callback),
    SMOKE.read_callback_health(bad_callback),
)

print("Android Oboe smoke diagnostics parser checks passed.")
