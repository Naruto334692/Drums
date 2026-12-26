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
DEEPLINK = os.environ.get("MUSIC_MASTER_DEEPLINK", "musicmaster://electronic")
REPORT = Path(os.environ.get("AUDIO_EMULATOR_REPORT", "android-emulator-audio-smoke.json"))
ADB = os.environ.get("ADB", "adb")


def run(args: list[str], *, timeout: int = 30, check: bool = True) -> str:
    proc = subprocess.run(
        [ADB, *args], text=True, stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT, timeout=timeout,
    )
    if check and proc.returncode:
        raise RuntimeError(f"adb {' '.join(args)} failed ({proc.returncode}):\n{proc.stdout[-5000:]}")
    return proc.stdout


def dump_ui() -> tuple[str, list[dict[str, str]]]:
    run(["shell", "uiautomator", "dump", "/sdcard/mm-window.xml"], timeout=20)
    raw = run(["exec-out", "cat", "/sdcard/mm-window.xml"], timeout=10)
    root = ET.fromstring(raw)
    nodes: list[dict[str, str]] = []
    for node in root.iter("node"):
        nodes.append({
            "text": node.attrib.get("text", ""),
            "description": node.attrib.get("content-desc", ""),
            "bounds": node.attrib.get("bounds", ""),
        })
    text_blob = " | ".join(
        value for node in nodes for value in (node["text"], node["description"]) if value
    )
    return text_blob, nodes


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
        expected_notes = ["C4", "C♯4", "D4", "D♯4", "E4", "F4", "F♯4", "G4", "G♯4", "A4", "A♯4", "B4"]
        details["scrolls"] = 0

        def visible_note_node(target: str, visible_nodes: list[dict[str, str]]) -> dict[str, str] | None:
            for item in visible_nodes:
                for label in (item["description"], item["text"]):
                    match = re.search(r"(?:Нота\s+[^,]+,\s*)?([A-G](?:♯)?4)", label)
                    if match and match.group(1) == target and item["bounds"]:
                        return item
            return None

        size_text = run(["shell", "wm", "size"]).strip()
        size_match = re.search(r"(\d+)x(\d+)", size_text)
        if not size_match:
            return fail("Не удалось определить размер экрана Android для прокрутки клавиатуры.", {
                **details, "wm_size": size_text,
            })
        screen_width, screen_height = map(int, size_match.groups())
        swipe_x = max(4, int(screen_width * 0.015))

        for note in expected_notes:
            key_node = visible_note_node(note, nodes)
            scroll_attempts = 0
            while key_node is None and scroll_attempts < 5:
                # The keyboard is inside the app's ScrollView. Swipe in the
                # left gutter so the gesture scrolls the page, not a piano key.
                run([
                    "shell", "input", "swipe",
                    str(swipe_x), str(int(screen_height * 0.82)),
                    str(swipe_x), str(int(screen_height * 0.28)), "450",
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

            bounds = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", key_node["bounds"])
            if not bounds:
                return fail(f"Некорректные координаты клавиши {note}.", details)
            x1, y1, x2, y2 = map(int, bounds.groups())
            x, y = (x1 + x2) // 2, (y1 + y2) // 2

            press = subprocess.Popen(
                [ADB, "shell", "input", "swipe", str(x), str(y), str(x), str(y), "1400"],
                stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT,
            )
            observed_on = False
            on_text = ""
            on_deadline = time.monotonic() + 2.4
            while time.monotonic() < on_deadline and press.poll() is None:
                on_text, _ = dump_ui()
                voice_match = re.search(r"активных голосов\s+(\d+)", on_text, re.IGNORECASE)
                if voice_match and int(voice_match.group(1)) >= 1:
                    observed_on = True
                    break
                time.sleep(0.2)
            try:
                press.wait(timeout=5)
            except subprocess.TimeoutExpired:
                press.kill()
                return fail(f"Зависло нажатие клавиши {note}.", details)
            if not observed_on:
                return fail(
                    f"Нативный аудиодвижок не показал активный голос для клавиши {note}.",
                    {**details, "screen_text": on_text[-3000:]},
                )
            details["voice_on_checks"] += 1

            released = False
            release_text = ""
            release_deadline = time.monotonic() + 4.0
            while time.monotonic() < release_deadline:
                release_text, _ = dump_ui()
                count_match = re.search(r"активных голосов\s+(\d+)", release_text, re.IGNORECASE)
                if count_match and int(count_match.group(1)) == 0:
                    released = True
                    break
                time.sleep(0.25)
            if not released:
                return fail(
                    f"После отпускания клавиши {note} голос не завершился за 4 секунды.",
                    {**details, "screen_text": release_text[-3000:]},
                )
            details["voice_release_checks"] += 1
            details["notes_tested"].append(note)

        pid = run(["shell", "pidof", PACKAGE], check=False).strip()
        if not pid:
            return fail("Приложение завершилось после тестирования клавиш.", details)
        details["pid"] = pid
        details["final_status"] = dump_ui()[0][-2000:]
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
