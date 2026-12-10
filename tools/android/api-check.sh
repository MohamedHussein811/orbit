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
