#!/bin/bash
# Starts the installed app the way a user does after a store install: app data cleared, no
# first-run switches (DevTools only), opened from its launcher icon. Passes when the app still runs
# after 60 seconds and the crash buffer does not name it.
# Usage: first-run.sh <package> <folder for the screen and logs>
set -uo pipefail
package=$1
out=$2
mkdir -p "$out"

adb shell pm clear "$package" > /dev/null
flags="_ --enable-remote-debugging --remote-debugging-socket-name=chrome_devtools_remote"
adb shell "echo '$flags' > /data/local/tmp/chrome-command-line"
adb shell "echo '$flags' > /data/local/chrome-command-line" 2> /dev/null || true
adb logcat -c
adb logcat -b crash -c
adb shell monkey -p "$package" -c android.intent.category.LAUNCHER 1 > /dev/null

status=0
for second in $(seq 5 5 60); do
  sleep 5
  if ! adb shell pidof "$package" > /dev/null 2>&1; then
    echo "::error::first run: $package is not running after $second seconds"
    status=1
    break
  fi
done

adb shell screencap -p /sdcard/first-run.png > /dev/null 2>&1 && adb pull /sdcard/first-run.png "$out/first-run.png" > /dev/null || true
adb logcat -d -v threadtime > "$out/first-run-logcat.txt" 2> /dev/null || true
adb logcat -d -b crash > "$out/first-run-crash.txt" 2> /dev/null || true
echo "top activity: $(adb shell dumpsys activity activities | grep -m1 -E 'topResumedActivity|mResumedActivity' | tr -s ' ')"
adb forward tcp:9222 localabstract:chrome_devtools_remote > /dev/null 2>&1 || true
echo "DevTools targets: $(curl -fsS http://127.0.0.1:9222/json/list 2> /dev/null | grep -oE '"url": *"[^"]*"' | tr '\n' ' ')"

if grep -q "$package" "$out/first-run-crash.txt"; then
  echo "::error::first run: the crash buffer names $package"
  status=1
fi
if [ "$status" -ne 0 ]; then
  echo "=== crash buffer"
  tail -150 "$out/first-run-crash.txt"
  echo "=== app lines"
  grep -E "AndroidRuntime|DEBUG  |libc  |ActivityManager|ActivityTaskManager|$package|cr_" "$out/first-run-logcat.txt" |
    cut -c1-260 | tail -150 || true
fi
exit "$status"
