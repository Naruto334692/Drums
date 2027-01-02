#!/usr/bin/env python3
"""Exercise the Android Oboe synth screen on a booted emulator via adb."""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

PACKAGE = os.environ.get("MUSIC_MASTER_PACKAGE", "app.barabany.course")
DEEPLINK = os.environ.get("MUSIC_MASTER_DEEPLINK", "musicmaster://electronic?smokeTest=1")
REPORT = Path(os.environ.get("AUDIO_EMULATOR_REPORT", "android-emulator-audio-smoke.json"))
SCREENSHOT = Path(os.environ.get("AUDIO_EMULATOR_SCREENSHOT", "android-emulator-key-press.png"))
ADB = os.environ.get("ADB", "adb")


def run(args: list[str], *, timeout: int = 30, check: bool = True) -> str:
    proc = subprocess.run(
        [ADB, *args], text=True, stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT, timeout=timeout,
    )
    if check and proc.returncode:
        raise RuntimeError(f"adb {' '.join(args)} failed ({proc.returncode}):\n{proc.stdout[-5000:]}")
    return proc.stdout


def dump_ui() -> tuple[str, list[dict]]:
    last_diagnostic: dict = {}
    for attempt in range(1, 6):
        try:
            # Remove a stale file so an unsuccessful uiautomator invocation
            # cannot leave the previous screen tree looking like a fresh dump.
            run(["shell", "rm", "-f", "/sdcard/mm-window.xml"], timeout=10, check=False)
            dump_output = run(
                ["shell", "uiautomator", "dump", "/sdcard/mm-window.xml"],
                timeout=25,
                check=False,
            )
            raw = run(
                ["exec-out", "cat", "/sdcard/mm-window.xml"],
                timeout=10,
                check=False,
            )
            xml_text = raw.lstrip("\ufeff \t\r\n")
            if not (xml_text.startswith("<?xml") or xml_text.startswith("<hierarchy")):
                last_diagnostic = {
                    "attempt": attempt,
                    "dump_output": dump_output[-1000:],
                    "raw_length": len(raw),
                    "raw_prefix": raw[:500],
                    "reason": "uiautomator did not produce an XML document",
                }
                time.sleep(min(1.5, 0.3 * attempt))
                continue

            try:
                root = ET.fromstring(xml_text)
            except ET.ParseError as exc:
                last_diagnostic = {
                    "attempt": attempt,
                    "dump_output": dump_output[-1000:],
                    "raw_length": len(raw),
                    "raw_prefix": raw[:500],
                    "reason": str(exc),
                }
                time.sleep(min(1.5, 0.3 * attempt))
                continue

            nodes: list[dict] = []

            def visit(node: ET.Element, ancestors: list[dict[str, str]]) -> None:
                current = {
                    "text": node.attrib.get("text", ""),
                    "description": node.attrib.get("content-desc", ""),
                    "bounds": node.attrib.get("bounds", ""),
                    "selected": node.attrib.get("selected", "false"),
                    "clickable": node.attrib.get("clickable", "false"),
                    "class": node.attrib.get("class", ""),
                }
                nodes.append({**current, "ancestors": ancestors})
                for child in node.findall("node"):
                    visit(child, [*ancestors, current])

            for top_node in root.findall("node"):
                visit(top_node, [])
            if not nodes:
                last_diagnostic = {
                    "attempt": attempt,
                    "dump_output": dump_output[-1000:],
                    "raw_length": len(raw),
                    "raw_prefix": raw[:500],
                    "reason": "valid XML contained no accessibility nodes",
                }
                time.sleep(min(1.5, 0.3 * attempt))
                continue

            text_blob = " | ".join(
                value for node in nodes
                for value in (node["text"], node["description"]) if value
            )
            return text_blob, nodes
        except Exception as exc:
            last_diagnostic = {
                "attempt": attempt,
                "reason": f"{type(exc).__name__}: {exc}",
            }
            time.sleep(min(1.5, 0.3 * attempt))

    raise RuntimeError(
        "uiautomator failed to provide a valid screen XML after five attempts: "
        + json.dumps(last_diagnostic, ensure_ascii=False)
    )


def is_keyboard_screen(screen_text: str) -> bool:
    """Recognize the keyboard by stable audio/key markers, not its scrollable title.

    The ScrollView legitimately moves the heading out of the accessibility tree
    when the lower octave row is brought above Android's gesture-navigation zone.
    """
    # The audio diagnostics card can scroll off-screen while the keyboard stays visible.
    # In that case, accept live callback counters as proof that the native stream remains active.
    has_frequency = bool(re.search(r"Частота\s+\d+\s*Гц", screen_text))
    has_live_callback = bool(
        re.search(r"callback:\s*\d+", screen_text, re.IGNORECASE)
        and re.search(r"обработано кадров:\s*\d+", screen_text, re.IGNORECASE)
        and re.search(r"ошибок callback:\s*0", screen_text, re.IGNORECASE)
        and re.search(r"ошибок потока:\s*0", screen_text, re.IGNORECASE)
    )
    has_audio_status = has_frequency or has_live_callback
    has_key_label = bool(re.search(r"(?<![A-Z])[A-G](?:♯)?4(?![A-Z0-9])", screen_text))
    return has_audio_status and has_key_label


def read_callback_health(screen_text: str) -> dict[str, int | None]:
    """Read software callback counters rendered by the local diagnostics panel."""
    patterns = {
        "callback_count": r"callback:\s*(\d+)",
        "processed_frames": r"обработано кадров:\s*(\d+)",
        "silence_frames": r"кадров аварийной тишины:\s*(\d+)",
        "callback_failures": r"ошибок callback:\s*(\d+)",
        "stream_errors": r"ошибок потока:\s*(\d+)",
    }
    result: dict[str, int | None] = {}
    for key, pattern in patterns.items():
        match = re.search(pattern, screen_text, re.IGNORECASE)
        result[key] = int(match.group(1)) if match else None
    return result


def read_stream_buffer_diagnostics(screen_text: str) -> dict[str, int | bool | None]:
    """Read requested/applied Oboe buffer sizing, capacity and tuner support."""
    patterns = {
        "applied_buffer_frames": r"буфер\s+(\d+)\s+кадров",
        "requested_buffer_frames": r"запрошено\s+(\d+)\s+кадров",
        "frames_per_burst": r"framesPerBurst\s+(\d+)",
        "buffer_capacity_frames": r"capacity\s+(\d+)\s+кадров",
    }
    result: dict[str, int | bool | None] = {}
    for key, pattern in patterns.items():
        match = re.search(pattern, screen_text, re.IGNORECASE)
        result[key] = int(match.group(1)) if match else None
    tuner = re.search(r"адаптация буфера AAudio:\s*(доступна|недоступна)", screen_text, re.IGNORECASE)
    result["buffer_tuner_available"] = (
        tuner.group(1).lower() == "доступна" if tuner else None
    )
    return result


def has_complete_stream_diagnostics(
    buffer_diagnostics: dict[str, int | bool | None],
    callback_health: dict[str, int | None],
) -> bool:
    """Return true only when the current UI snapshot contains every required metric."""
    required_buffer_metrics = (
        "applied_buffer_frames", "requested_buffer_frames",
        "frames_per_burst", "buffer_capacity_frames",
    )
    if any(
        buffer_diagnostics.get(key) is None or buffer_diagnostics[key] <= 0
        for key in required_buffer_metrics
    ):
        return False
    if buffer_diagnostics["applied_buffer_frames"] > buffer_diagnostics["buffer_capacity_frames"]:
        return False

    return (
        callback_health.get("callback_count") is not None
        and callback_health["callback_count"] > 0
        and callback_health.get("processed_frames") is not None
        and callback_health["processed_frames"] > 0
        and callback_health.get("silence_frames") == 0
        and callback_health.get("callback_failures") == 0
        and callback_health.get("stream_errors") == 0
    )


def fail(message: str, details: dict) -> int:
    try:
        details["logcat_tail"] = run(["logcat", "-d", "-t", "800"], timeout=20, check=False)[-16000:]
    except Exception as exc:
        details["logcat_error"] = str(exc)
    REPORT.write_text(json.dumps({"result": "FAIL", "error": message, **details}, ensure_ascii=False, indent=2), encoding="utf-8")
    print("ANDROID_EMULATOR_AUDIO_SMOKE_RESULT " + json.dumps({"result": "FAIL", "error": message}, ensure_ascii=False))
    print(message, file=sys.stderr)
    return 1


def main() -> int:
    details: dict = {
        "package": PACKAGE,
        "deeplink": DEEPLINK,
        "notes_tested": [],
        "voice_on_checks": 0,
        "voice_release_checks": 0,
    }
    try:
        details["device_serial"] = run(["get-serialno"]).strip()
        details["device_model"] = run(["shell", "getprop", "ro.product.model"]).strip()
        details["android_release"] = run(["shell", "getprop", "ro.build.version.release"]).strip()
        run(["install", "-r", "music-master.apk"], timeout=180)
        run(["shell", "am", "force-stop", PACKAGE])
        run([
            "shell", "am", "start", "-W", "-a", "android.intent.action.VIEW",
            "-d", DEEPLINK, "-p", PACKAGE,
        ], timeout=45)

        active_text = "НАТИВНЫЙ АУДИОПОТОК АКТИВЕН"
        nodes: list[dict[str, str]] = []
        screen_text = ""
        deadline = time.monotonic() + 50
        while time.monotonic() < deadline:
            screen_text, nodes = dump_ui()
            if active_text in screen_text:
                break
            time.sleep(1)
        else:
            return fail(
                "Экран синтезатора не подтвердил активный нативный Oboe-поток за 50 секунд.",
                {**details, "screen_text": screen_text[-6000:]},
            )

        if not re.search(r"Частота\s+\d+\s*Гц", screen_text):
            return fail("Поток активен, но UI не показывает действительную частоту дискретизации.",
                        {**details, "screen_text": screen_text[-6000:]})

        details["initial_status"] = screen_text[-2500:]
        details["initial_buffer_diagnostics"] = read_stream_buffer_diagnostics(screen_text)
        expected_notes = ["C4", "C♯4", "D4", "D♯4", "E4", "F4", "F♯4", "G4", "G♯4", "A4", "A♯4", "B4"]
        details["scrolls"] = 0

        def bounds_area(value: str) -> int:
            match = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", value)
            if not match:
                return 2**63 - 1
            x1, y1, x2, y2 = map(int, match.groups())
            if x2 <= x1 or y2 <= y1:
                return 2**63 - 1
            return (x2 - x1) * (y2 - y1)

        def visible_note_node(target: str, visible_nodes: list[dict]) -> dict | None:
            candidates: list[dict] = []
            for item in visible_nodes:
                matched_label = ""
                for label in (item.get("description", ""), item.get("text", "")):
                    match = re.search(r"(?:Нота\s+[^,]+,\s*)?([A-G](?:♯)?4)", label)
                    if match and match.group(1) == target:
                        matched_label = label
                        break
                if not matched_label:
                    continue

                clickable_ancestors = [
                    ancestor for ancestor in item.get("ancestors", [])
                    if ancestor.get("clickable") == "true" and ancestor.get("bounds")
                ]
                tap_node = clickable_ancestors[-1] if clickable_ancestors else item
                tap_bounds = tap_node.get("bounds", "")
                if not tap_bounds:
                    continue
                candidates.append({
                    **item,
                    "matched_label": matched_label,
                    "matched_bounds": item.get("bounds", ""),
                    "tap_bounds": tap_bounds,
                    "tap_source": "clickable_ancestor" if clickable_ancestors else "matched_node",
                    "tap_class": tap_node.get("class", ""),
                    "tap_selected": tap_node.get("selected", "false"),
                    "tap_clickable": tap_node.get("clickable", "false"),
                    "tap_area": str(bounds_area(tap_bounds)),
                })
            if not candidates:
                return None
            # Prefer the smallest clickable key container; avoid tapping a
            # full-width row or the surrounding audio status/card container.
            candidates.sort(key=lambda node: (
                0 if node["tap_source"] == "clickable_ancestor" else 1,
                bounds_area(node["tap_bounds"]),
            ))
            return candidates[0]

        def read_active_voice_count(screen_text: str, key_node: dict | None = None) -> int | None:
            # The diagnostics card scrolls out of view for the lower keyboard rows.
            # Smoke mode mirrors the native voice count into each key's accessible label,
            # so the live voice count remains measurable without scrolling during a hold.
            text_parts = [screen_text]
            if key_node is not None:
                text_parts.extend((key_node.get("text", ""), key_node.get("description", "")))
                text_parts.extend(
                    ancestor.get("description", "")
                    for ancestor in key_node.get("ancestors", [])
                )
            voice_text = " | ".join(part for part in text_parts if part)
            match = re.search(r"активных голосов\s+(\d+)", voice_text, re.IGNORECASE)
            return int(match.group(1)) if match else None

        size_text = run(["shell", "wm", "size"]).strip()
        size_match = re.search(r"(\d+)x(\d+)", size_text)
        if not size_match:
            return fail("Не удалось определить размер экрана Android для прокрутки клавиатуры.", {
                **details, "wm_size": size_text,
            })
        screen_width, screen_height = map(int, size_match.groups())
        # Keep scrolling away from Android's left/right edge-back gestures.
        scroll_x = screen_width // 2

        # The centered Android gesture-navigation indicator can overlap a
        # keyboard label even when the clickable tile itself extends far above
        # the bottom edge. Keep the *label center* above a conservative guard;
        # if it is not, scroll the page upward before sending the touch.
        safe_bottom_px = max(72, int(screen_height * 0.04))
        gesture_exclusion_px = max(230, int(screen_height * 0.12))
        safe_touch_bottom = screen_height - gesture_exclusion_px

        for note in expected_notes:
            # Refresh the accessibility tree before every key. Press/release
            # state updates can move the lower keyboard row as the diagnostics
            # panel changes height; coordinates from the previous key may then
            # point above the next key and produce a false Oboe failure.
            screen_text, nodes = dump_ui()
            if not is_keyboard_screen(screen_text):
                return fail(
                    f"Экран клавиатуры не подтверждён перед нажатием {note}.",
                    {**details, "screen_text": screen_text[-3000:], "next_note": note},
                )
            key_node = visible_note_node(note, nodes)
            scroll_attempts = 0

            def tap_bounds_are_safe(candidate: dict | None) -> bool:
                if candidate is None:
                    return False
                candidate_bounds = re.fullmatch(
                    r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]",
                    candidate.get("tap_bounds", ""),
                )
                if not candidate_bounds:
                    return False
                left, top, right, bottom = map(int, candidate_bounds.groups())
                key_height = bottom - top
                if key_height < 24:
                    return False
                # It is enough for the actual touch point to be inside the
                # clickable key and above Android's gesture area. Requiring
                # the entire key tile to clear that area can reject the last
                # row even though its upper half is safely touchable.
                safe_y_min = top + max(8, int(key_height * 0.15))
                safe_y_max = min(bottom - 8, safe_touch_bottom - 8)
                if safe_y_min > safe_y_max:
                    return False
                parent_center_y = (top + bottom) // 2
                label = re.fullmatch(
                    r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]",
                    candidate.get("matched_bounds", ""),
                )
                if label:
                    lx1, ly1, lx2, ly2 = map(int, label.groups())
                    label_center_x = (lx1 + lx2) // 2
                    label_center_y = (ly1 + ly2) // 2
                    # Android's gesture-navigation pill can overlap the
                    # clickable parent's geometric center (notably the middle
                    # C♯ key). Prefer the center of the visible key label,
                    # which is still inside the clickable parent and above
                    # the system gesture area.
                    return (
                        left <= label_center_x < right and
                        top <= label_center_y < bottom and
                        safe_y_min <= label_center_y <= safe_y_max
                    )
                return safe_y_min <= parent_center_y <= safe_y_max

            while (key_node is None or not tap_bounds_are_safe(key_node)) and scroll_attempts < 5:
                # Short vertical swipe in the center gutter: move the target
                # label above the gesture indicator without a large page jump.
                run([
                    "shell", "input", "swipe",
                    str(scroll_x), str(int(screen_height * 0.62)),
                    str(scroll_x), str(int(screen_height * 0.50)), "350",
                ])
                time.sleep(0.35)
                screen_text, nodes = dump_ui()
                key_node = visible_note_node(note, nodes)
                scroll_attempts += 1
                details["scrolls"] += 1

            if key_node is None:
                visible = sorted({
                    label
                    for item in nodes
                    for label in (item["description"], item["text"])
                    if re.search(r"[A-G](?:♯)?4", label)
                })
                return fail(
                    f"Клавиша {note} не найдена после {scroll_attempts} прокруток.",
                    {**details, "screen_text": screen_text[-6000:], "visible_key_labels": visible},
                )
            if not tap_bounds_are_safe(key_node):
                return fail(
                    f"Клавиша {note} осталась в зоне системной навигации после {scroll_attempts} прокруток.",
                    {
                        **details,
                        "tap_bounds": key_node.get("tap_bounds"),
                        "safe_touch_bottom": safe_touch_bottom,
                        "gesture_exclusion_px": gesture_exclusion_px,
                    },
                )

            bounds = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", key_node["tap_bounds"])

            if not bounds:
                return fail(f"Некорректные координаты клавиши {note}.", details)
            x1, y1, x2, y2 = map(int, bounds.groups())
            key_height = y2 - y1
            if x2 <= x1 or key_height < 24:
                return fail(f"Слишком маленькая область нажатия клавиши {note}.", {
                    **details, "tap_bounds": key_node["tap_bounds"],
                })

            # The visible key label is the safest stable point: it lies inside the
            # clickable tile while avoiding the gesture-navigation pill.
            safe_y_min = y1 + max(8, int(key_height * 0.15))
            safe_y_max = min(y2 - 8, safe_touch_bottom - 8)
            if safe_y_min > safe_y_max:
                return fail(
                    f"Для клавиши {note} нет безопасной точки выше системной панели навигации.",
                    {
                        **details,
                        "tap_bounds": key_node["tap_bounds"],
                        "safe_y_min": safe_y_min,
                        "safe_y_max": safe_y_max,
                        "screen_height": screen_height,
                    },
                )
            # Use the center of the visible key label after verifying that it remains
            # inside the clickable parent and above Android's gesture guard.
            label_bounds = re.fullmatch(
                r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]",
                key_node.get("matched_bounds", ""),
            )
            label_center_x = None
            label_center_y = None
            if label_bounds:
                lx1, ly1, lx2, ly2 = map(int, label_bounds.groups())
                label_center_x = (lx1 + lx2) // 2
                label_center_y = (ly1 + ly2) // 2
            # Keep the touch point on the visible key label, not at the
            # parent's lower center where Android's navigation pill can steal
            # the gesture. The label is verified to be inside the parent.
            x = label_center_x if label_center_x is not None else (x1 + x2) // 2
            preferred_y = label_center_y if label_center_y is not None else (y1 + y2) // 2
            y = min(max(preferred_y, safe_y_min), safe_y_max)

            # Keep one long hold window, but take only one accessibility snapshot.
            # Repeated uiautomator dumps during a live touch gesture can stall the
            # emulator/UI process and make callback telemetry appear frozen.
            press_duration_ms = 35000
            details.setdefault("press_samples", [])
            press_started = time.monotonic()
            press = subprocess.Popen(
                [ADB, "shell", "input", "swipe", str(x), str(y), str(x), str(y), str(press_duration_ms)],
                stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT,
            )
            details.setdefault("key_press_targets", []).append({
                "note": note,
                "matched_bounds": key_node.get("matched_bounds"),
                "tap_bounds": key_node.get("tap_bounds"),
                "tap_source": key_node.get("tap_source"),
                "tap_class": key_node.get("tap_class"),
                "tap_clickable": key_node.get("tap_clickable"),
                "tap_selected": key_node.get("tap_selected"),
                "tap_area": key_node.get("tap_area"),
                "matched_label": key_node.get("matched_label"),
                "class": key_node.get("class"),
                "description": key_node.get("description"),
                "x": x,
                "y": y,
                "bounds_center_y": (y1 + y2) // 2,
                "label_center_y": label_center_y,
                "tap_strategy": "visible_key_label_center_inside_clickable_parent",
                "safe_bottom_px": safe_bottom_px,
                "gesture_exclusion_px": gesture_exclusion_px,
                "safe_touch_bottom": safe_touch_bottom,
                "scroll_attempts_for_safe_bounds": scroll_attempts,
                "safe_y_min": safe_y_min,
                "safe_y_max": safe_y_max,
            })
            observed_on = False
            observed_selected = False
            on_text = ""
            # Give Pressable onPressIn and the diagnostics refresh time to run.
            time.sleep(1.0)
            if press.poll() is None:
                on_text, on_nodes = dump_ui()
                if not is_keyboard_screen(on_text):
                    return fail(
                        f"Экран клавиатуры не подтверждён по аудио- и клавишным маркерам во время нажатия {note}.",
                        {
                            **details,
                            "screen_text": on_text[-3000:],
                            "touch_x": x,
                            "touch_y": y,
                            "ui_screen_lost": True,
                            "press_returncode": press.poll(),
                        },
                    )
                target_node = visible_note_node(note, on_nodes)
                selected = bool(target_node and target_node.get("selected") == "true")
                observed_selected = selected
                voice_count = read_active_voice_count(on_text, target_node)
                details["press_samples"].append({
                    "note": note,
                    "sample": 1,
                    "selected": selected,
                    "active_voices": voice_count,
                    **read_callback_health(on_text),
                    "swipe_process_running": press.poll() is None,
                    "matched_bounds": key_node.get("matched_bounds"),
                    "tap_bounds": key_node.get("tap_bounds"),
                    "tap_source": key_node.get("tap_source"),
                    "tap_class": key_node.get("tap_class"),
                    "tap_clickable": key_node.get("tap_clickable"),
                    "tap_area": key_node.get("tap_area"),
                    "matched_label": key_node.get("matched_label"),
                    "key_class": key_node.get("class"),
                    "key_description": key_node.get("description"),
                    "touch_x": x,
                    "touch_y": y,
                    "elapsed_ms": round((time.monotonic() - press_started) * 1000),
                })
                if note == "C4":
                    try:
                        with SCREENSHOT.open("wb") as screenshot:
                            subprocess.run(
                                [ADB, "exec-out", "screencap", "-p"],
                                stdout=screenshot, stderr=subprocess.PIPE,
                                timeout=15, check=True,
                            )
                        details["press_screenshot"] = str(SCREENSHOT)
                    except Exception as screen_error:
                        details["press_screenshot_error"] = str(screen_error)
                observed_on = voice_count is not None and voice_count >= 1
            try:
                press.wait(timeout=40)
            except subprocess.TimeoutExpired:
                press.kill()
                return fail(f"Зависло нажатие клавиши {note}.", {
                    **details, "screen_text": on_text[-3000:],
                })
            if not observed_on:
                return fail(
                    f"Нативный аудиодвижок не показал активный голос для клавиши {note}.",
                    {
                        **details,
                        "screen_text": on_text[-3000:],
                        "touch_selected_observed": observed_selected,
                        "press_returncode": press.returncode,
                    },
                )
            details["voice_on_checks"] += 1

            released = False
            release_text = ""
            release_samples: list[dict] = []
            # A single accessibility dump can take longer than five seconds on
            # this large screen. Use bounded attempts, each with its own 30 s
            # adb timeout, rather than a wall-clock deadline shorter than a dump.
            for release_sample_index in range(3):
                time.sleep(0.75)
                release_started = time.monotonic()
                release_text, release_nodes = dump_ui()
                release_dump_ms = round((time.monotonic() - release_started) * 1000)
                if not is_keyboard_screen(release_text):
                    return fail(
                        f"Экран клавиатуры не подтверждён по аудио- и клавишным маркерам после отпускания {note}.",
                        {
                            **details,
                            "screen_text": release_text[-3000:],
                            "ui_screen_lost": True,
                            "release_samples": release_samples,
                        },
                    )
                release_key = visible_note_node(note, release_nodes)
                voice_count = read_active_voice_count(release_text, release_key)
                selected_after_up = bool(
                    release_key and release_key.get("selected") == "true")
                release_samples.append({
                    "note": note,
                    "sample": release_sample_index + 1,
                    "active_voices": voice_count,
                    "selected": selected_after_up,
                    **read_callback_health(release_text),
                    "dump_elapsed_ms": release_dump_ms,
                    "press_returncode": press.returncode,
                })
                if voice_count == 0 and not selected_after_up:
                    released = True
                    break

            details.setdefault("release_samples", []).extend(release_samples)
            details["key_press_targets"][-1]["press_returncode"] = press.returncode
            details["key_press_targets"][-1]["press_elapsed_ms"] = round(
                (time.monotonic() - press_started) * 1000)
            details["key_press_targets"][-1]["released_ui_selected"] = (
                release_samples[-1]["selected"] if release_samples else None)
            details["key_press_targets"][-1]["released_voice_count"] = (
                release_samples[-1]["active_voices"] if release_samples else None)
            if note == "C4":
                try:
                    with Path("android-emulator-key-release.png").open("wb") as screenshot:
                        subprocess.run(
                            [ADB, "exec-out", "screencap", "-p"],
                            stdout=screenshot, stderr=subprocess.PIPE,
                            timeout=15, check=True,
                        )
                    details["release_screenshot"] = "android-emulator-key-release.png"
                except Exception as screen_error:
                    details["release_screenshot_error"] = str(screen_error)
            if not released:
                return fail(
                    f"После отпускания клавиши {note} не подтверждены selected=false и active_voices=0 за три UI-снимка.",
                    {
                        **details,
                        "screen_text": release_text[-3000:],
                        "release_samples": release_samples,
                    },
                )
            details["voice_release_checks"] += 1
            details["notes_tested"].append(note)

        pid = run(["shell", "pidof", PACKAGE], check=False).strip()
        if not pid:
            return fail("Приложение завершилось после тестирования клавиш.", details)
        details["pid"] = pid
        # The keyboard checks scroll the ScrollView down. The final Oboe buffer
        # line sits near the top of the diagnostics card, while callback counters
        # can remain visible lower down. Capture one complete, fresh snapshot after
        # returning the page to the top instead of failing on a partial viewport.
        final_text = ""
        buffer_diagnostics: dict[str, int | bool | None] = {}
        callback_health: dict[str, int | None] = {}
        final_capture_attempts: list[dict] = []
        complete_snapshot = False
        for attempt in range(1, 7):
            if attempt > 1:
                run([
                    "shell", "input", "swipe",
                    str(scroll_x), str(int(screen_height * 0.40)),
                    str(scroll_x), str(int(screen_height * 0.80)), "350",
                ])
                time.sleep(0.35)

            final_text, _ = dump_ui()
            buffer_diagnostics = read_stream_buffer_diagnostics(final_text)
            callback_health = read_callback_health(final_text)
            complete_snapshot = has_complete_stream_diagnostics(
                buffer_diagnostics, callback_health
            )
            final_capture_attempts.append({
                "attempt": attempt,
                "buffer_diagnostics": buffer_diagnostics,
                "callback_health": callback_health,
                "complete": complete_snapshot,
            })
            if complete_snapshot:
                break

        details["final_status"] = final_text[-4000:]
        details["buffer_diagnostics"] = buffer_diagnostics
        details["callback_health"] = callback_health
        details["final_capture_attempts"] = final_capture_attempts
        if not complete_snapshot:
            return fail(
                "Не удалось получить полный снимок диагностики Oboe после возврата к верхней части экрана.",
                details,
            )
        details["result"] = "PASS"
        REPORT.write_text(json.dumps(details, ensure_ascii=False, indent=2), encoding="utf-8")
        print("ANDROID_EMULATOR_AUDIO_SMOKE_RESULT " + json.dumps({
            "result": "PASS",
            "android_release": details["android_release"],
            "notes_tested": len(details["notes_tested"]),
            "voice_on_checks": details["voice_on_checks"],
            "voice_release_checks": details["voice_release_checks"],
        }, ensure_ascii=False))
        return 0
    except Exception as exc:
        return fail(str(exc), details)


if __name__ == "__main__":
    raise SystemExit(main())
