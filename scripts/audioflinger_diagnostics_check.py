#!/usr/bin/env python3
"""Regression tests for AudioFlinger dump parsing."""
from __future__ import annotations

from audioflinger_diagnostics import parse_audioflinger_dump


def check(name: str, ok: bool) -> None:
    print(("PASS " if ok else "FAIL ") + name)
    if not ok:
        raise SystemExit(1)


def main() -> None:
    fixture = """
Output thread 0x1, name AudioOut_15, type MIXER:
  Normal mixer raw underrun counters: partial=0 empty=0
  1 Tracks of which 1 are active
  Type Id Active Client Session Port Id S Flags Format Chn mask SRate ST Usg CT G db L dB R dB VS dB Server FrmCnt FrmRdy F Underruns Flushed BitPerfect InternalMute Latency
            56    yes   2295      97      16 A  0x000 00000005 00000003  48000  3   e  2   -33     0     0     0  0127CD80   1920r   1920 A       256        0      false        false  130.50 t
"""
    result = parse_audioflinger_dump(fixture)
    track = result["active_tracks"][0]
    check("parses separate normal-mixer raw fast-track counters",
          result["normal_mixer_raw_underrun_partial"] == 0 and result["normal_mixer_raw_underrun_empty"] == 0)
    check("parses normal AudioTrack underrun frame count independently", track["underrun_frames"] == 256)
    check("converts underrun frames to milliseconds using track sample rate", track["underrun_ms"] == 5.333)
    check("parses active buffer and frame-ready values", track["buffer_frames"] == 1920 and track["frames_ready"] == 1920)
    check("parses AudioTrack latency estimate", track["estimated_track_latency_ms"] == 130.5)

    missing = parse_audioflinger_dump("AudioFlinger has no active tracks\n")
    check("keeps missing counters and tracks explicit instead of inventing zeros",
          missing["normal_mixer_raw_underrun_partial"] is None and
          missing["normal_mixer_raw_underrun_empty"] is None and
          missing["active_tracks"] == [])

    two_tracks = fixture + "            57    yes   2295      98      17 A  0x000 00000005 00000003  48000  3   e  2   -33     0     0     0  0127CD81   1920r   1920 A         0        0      false        false  131.00 t\n"
    multi = parse_audioflinger_dump(two_tracks)
    check("parses active tracks without merging their counters",
          len(multi["active_tracks"]) == 2 and
          [x["underrun_frames"] for x in multi["active_tracks"]] == [256, 0])

    print("All AudioFlinger diagnostics checks passed.")


if __name__ == "__main__":
    main()
