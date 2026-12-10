#!/bin/bash
# Runs on the emulator: installs a Play bundle as one universal APK and as the split APKs Play would
# serve this device (bundletool --connected-device, install-time modules only), and runs smoke.sh
# and first-run.sh on each. Runs every check, then fails if any failed.
# Usage: api-check.sh <bundle.aab> <bundletool.jar> <keystore made for this job> <out dir>
set -uo pipefail
bundle=$1
bundletool=$2
keystore=$3
out=$4
here=$(cd "$(dirname "$0")" && pwd)
package=org.novatech.orbit
mkdir -p "$out/universal" "$out/split"

adb wait-for-device
# Orbit is checked only once the package service answers three times in a row, 10 seconds apart:
# newer images can restart Android's framework after boot. The system's crash records are kept.
stable=0
waited=0
while [ "$waited" -lt 600 ]; do
  if adb shell pm path android > /dev/null 2>&1; then stable=$((stable + 1)); else stable=0; fi
  [ "$stable" -ge 3 ] && break
  sleep 10
  waited=$((waited + 10))
done
echo "package service answered 3 times in a row: $([ "$stable" -ge 3 ] && echo "yes, after $waited s" || echo "no, gave up after $waited s")"
adb root > /dev/null 2>&1 || true
adb wait-for-device
mkdir -p "$out/system"
adb logcat -d -b all > "$out/system/logcat-all.txt" 2> /dev/null || true
adb shell dmesg > "$out/system/dmesg.txt" 2> /dev/null || true
adb shell ls -l /data/tombstones > "$out/system/tombstones.txt" 2>&1 || true
adb pull /data/tombstones "$out/system/" > /dev/null 2>&1 || true
adb shell dumpsys dropbox --print system_server_crash system_server_native_crash system_server_watchdog \
  SYSTEM_TOMBSTONE system_app_crash system_app_native_crash > "$out/system/dropbox.txt" 2>&1 || true
echo "framework starts in the log: $(grep -c 'START com.android.internal.os.ZygoteInit' "$out/system/logcat-all.txt")"
echo "tombstones: $(tr '\n' ' ' < "$out/system/tombstones.txt")"
grep -E "^Cmdline:|^pid: |Abort message|^signal |Process: |FATAL EXCEPTION" "$out/system/dropbox.txt" "$out"/system/tombstones/* 2> /dev/null |
  sort | uniq -c | sort -rn | head -40 || true
if [ "$stable" -lt 3 ]; then
  echo "::error::the emulator's package service did not settle within 10 minutes; Orbit was not checked"
  exit 2
fi
release=$(adb shell getprop ro.build.version.release | tr -d '\r')
sdk=$(adb shell getprop ro.build.version.sdk | tr -d '\r')
page=$(adb shell getconf PAGESIZE 2> /dev/null | tr -d '\r')
echo "Android $release, SDK $sdk, page size ${page:-unknown}, ABIs $(adb shell getprop ro.product.cpu.abilist | tr -d '\r')"

sign=(--ks "$keystore" --ks-pass pass:checkonly --ks-key-alias check)
adb_path=$(command -v adb)
java -jar "$bundletool" build-apks --bundle "$bundle" --output "$out/universal.apks" --mode universal "${sign[@]}"
unzip -p "$out/universal.apks" universal.apk > "$out/universal.apk"
java -jar "$bundletool" build-apks --bundle "$bundle" --output "$out/split.apks" --connected-device \
  --adb "$adb_path" "${sign[@]}"
echo "split APKs for this device:"
unzip -l "$out/split.apks" | grep -E "\.apk$"

failed=""
for kind in split universal; do
  file=$out/$kind.apk
  [ "$kind" = split ] && file=$out/split.apks
  echo "::group::$kind: smoke.sh"
  BUNDLETOOL=$bundletool bash "$here/smoke.sh" "$file" "$out/$kind" || failed="$failed $kind-smoke"
  echo "::endgroup::"
  echo "::group::$kind: first launch from the launcher"
  bash "$here/first-run.sh" "$package" "$out/$kind" || failed="$failed $kind-first-run"
  echo "::endgroup::"
done

if [ -n "$failed" ]; then
  echo "::error::Android $release (SDK $sdk, page size ${page:-unknown}) failed:$failed"
  exit 1
fi
echo "Android $release (SDK $sdk, page size ${page:-unknown}): every check passed"
