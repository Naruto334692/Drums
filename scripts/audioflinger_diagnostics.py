#!/usr/bin/env python3
"""Parse AudioFlinger dumpsys output into explicit per-track diagnostics.

The Underruns column in the active-track table is a frame count. It must not
be conflated with the separate fast-track raw partial/empty counters.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Any

RAW_UNDERRUN_RE = re.compile(
    r"Normal mixer raw underrun counters:\s*partial=(\d+)\s+empty=(\d+)"
)


def _int(value: str) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _float(value: str) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def parse_audioflinger_dump(text: str) -> dict[str, Any]:
    """Extract raw FastTrack counters and active AudioTrack underrun frames."""
    partial = empty = None
    for line in text.splitlines():
        match = RAW_UNDERRUN_RE.search(line)
        if match:
            partial, empty = int(match.group(1)), int(match.group(2))
            break

    tracks: list[dict[str, Any]] = []
    for line in text.splitlines():
        tokens = line.split()
        if "yes" not in tokens:
            continue
        active_index = tokens.index("yes")
        if active_index < 1:
            continue
        track_id = _int(tokens[active_index - 1])
        sample_rate_index = active_index + 8
        underrun_index = active_index + 20
        buffer_index = active_index + 17
        latency_index = active_index + 24
        if max(sample_rate_index, underrun_index, buffer_index) >= len(tokens):
            continue
        sample_rate = _int(tokens[sample_rate_index])
        underrun_frames = _int(tokens[underrun_index])
        frame_count_token = tokens[buffer_index]
        buffer_match = re.fullmatch(r"(\d+)([re]?)", frame_count_token)
        frame_count = _int(buffer_match.group(1)) if buffer_match else None
        if sample_rate is None or not 8000 <= sample_rate <= 384000:
            continue
        if underrun_frames is None or underrun_frames < 0 or frame_count is None:
            continue
        frames_ready = _int(tokens[buffer_index + 1]) if buffer_index + 1 < len(tokens) else None
        filling_state = tokens[buffer_index + 2] if buffer_index + 2 < len(tokens) else None
        flushed_frames = _int(tokens[underrun_index + 1]) if underrun_index + 1 < len(tokens) else None
        latency = _float(tokens[latency_index]) if latency_index < len(tokens) else None
        tracks.append({
            "track_id": track_id,
            "sample_rate_hz": sample_rate,
            "buffer_frames": frame_count,
            "buffer_modified_marker": buffer_match.group(2) if buffer_match else "",
            "frames_ready": frames_ready,
            "filling_state": filling_state,
            "underrun_frames": underrun_frames,
            "underrun_ms": round(underrun_frames * 1000.0 / sample_rate, 3),
            "flushed_frames": flushed_frames,
            "estimated_track_latency_ms": latency,
        })

    return {
        "normal_mixer_raw_underrun_partial": partial,
        "normal_mixer_raw_underrun_empty": empty,
        "active_tracks": tracks,
        "active_track_count": len(tracks),
        "interpretation": (
            "The normal-mixer raw partial/empty counters are separate from each "
            "AudioTrack Underruns frame counter. Compare both; neither replaces the other."
        ),
    }


def enrich_report(report_path: Path, dump_path: Path) -> dict[str, Any]:
    dump = dump_path.read_text(encoding="utf-8", errors="replace") if dump_path.exists() else ""
    parsed = parse_audioflinger_dump(dump)
    if report_path.exists():
        report = json.loads(report_path.read_text(encoding="utf-8"))
        report["audio_flinger"] = parsed
        report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return parsed


def main() -> int:
    report_path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("android-emulator-audio-smoke.json")
    dump_path = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("android-emulator-diagnostics/audio-flinger.txt")
    parsed = enrich_report(report_path, dump_path)
    print("AUDIOFLINGER_DIAGNOSTICS " + json.dumps(parsed, ensure_ascii=False))
    if not dump_path.exists():
        print("AudioFlinger dump is unavailable; diagnostics were recorded as empty.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
