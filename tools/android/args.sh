#!/bin/bash
# Writes Orbit's Android build settings to the given file, with target_cpu from ANDROID_CPU
# (default arm64), leaving the file untouched when nothing changed.
#
# Play needs a higher versionCode for every upload. Chromium's own code leaves out the version's
# second part, which holds Orbit's release number, so the code is set here as
# {BUILD}{PATCH, 3 digits}{slot, 2 digits}, with slot = 2 x (release + EXTRA_UPLOADS) + ABI digit
# (arm64 0, x64 1): 160.11.8195.35 gives 819503578 (arm64) and 819503579 (x64). Play gives each
# device the highest code it can run, and x86_64 devices can also install arm64 through
# translation, so the x64 bundle must have the higher code. EXTRA_UPLOADS keeps the slot above the
# codes already on phones for this BUILD and PATCH (Play uploads, test builds). It may only get
# smaller together with a newer Chromium.
EXTRA_UPLOADS=28
set -euo pipefail
dest=$1
src=$(cd "$(dirname "$dest")/../.." && pwd)
cpu=${ANDROID_CPU:-arm64}
case "$cpu" in
  arm64) abi=0 ;;
  x64) abi=1 ;;
  *) echo "no versionCode digit for target_cpu $cpu" >&2; exit 1 ;;
esac
version() { sed -n "s/^$1=\([0-9]*\)$/\1/p" "$src/chrome/VERSION"; }
release=$(version MINOR)
slot=$(( (release + EXTRA_UPLOADS) * 2 + abi ))
if [ "$slot" -gt 99 ]; then
  echo "versionCode slot $slot does not fit two digits" >&2
  exit 1
fi
code=$(( $(version BUILD) * 100000 + $(version PATCH) * 100 + slot ))
{
  sed "s/^target_cpu = .*/target_cpu = \"$cpu\"/" "$(dirname "$0")/args.gn"
  echo "android_override_version_code = \"$code\""
  # Play refuses debuggable apps, which Chromium makes outside official builds.
  echo "debuggable_apks = false"
} > "$dest.new"
if cmp -s "$dest.new" "$dest"; then rm "$dest.new"; else mv "$dest.new" "$dest"; fi
echo "versionCode $code"
