#!/usr/bin/env bash
set -euo pipefail
apk="$1"
out="$2"
mkdir -p "$out"
pkg=fr.sklubot.crystalvault
adb install "$apk"
adb logcat -c
adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1
ready=0
for i in $(seq 1 40); do
  if adb shell dumpsys activity activities | grep -E 'mResumedActivity|topResumedActivity' | grep -q "$pkg"; then ready=1; break; fi
  sleep 1
done
test "$ready" = 1
sleep 5
pid="$(adb shell pidof "$pkg" | tr -d '\r' | awk '{print $1}')"
test -n "$pid"
adb logcat -d --pid="$pid" > "$out/game-logcat.txt"
if grep -E 'FATAL EXCEPTION|SCRIPT ERROR|Parse Error|Godot Engine.*ERROR' "$out/game-logcat.txt"; then exit 1; fi
adb exec-out screencap -p > "$out/game.png"
test -s "$out/game.png"
printf '%s\n' '{"platform":"android-x86_64-emulator","installed":true,"foreground":true,"processAlive":true,"completePlaythroughVerified":false,"visualVerified":false}' > "$out/runtime-proof.json"
