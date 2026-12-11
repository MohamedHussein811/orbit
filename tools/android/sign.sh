#!/bin/bash
# Signs an Android build with Orbit's upload key: the App Bundle, and the APK people install, which
# bundletool builds from the signed bundle as one universal APK. Its native code is compressed, so it
# is about half the size of Chromium's ChromePublic.apk (244 MB against 432 MB for 1.0.8 arm64).
# Usage: sign.sh <ChromePublic.aab> <output folder> <version> <arm64 or x64>
# Env: KEYSTORE (base64 PKCS12 keystore, key alias "orbit"), ANDROID_UPLOAD_KEYSTORE_PASSWORD.
# Writes Orbit-<version>-android-<cpu>.apk and Orbit-<version>-android-<cpu>.aab.
set -euo pipefail
aab_in=$1
out=$2
version=$3
cpu=$4
case "$cpu" in
  arm64) abi=arm64-v8a ;;
  x64) abi=x86_64 ;;
  *) echo "::error::sign.sh: the CPU must be arm64 or x64, not '$cpu'"; exit 1 ;;
esac
BUNDLETOOL_URL=https://github.com/google/bundletool/releases/download/1.18.1/bundletool-all-1.18.1.jar
BUNDLETOOL_SHA256=675786493983787ffa11550bdb7c0715679a44e1643f3ff980a529e9c822595c

[ -n "${KEYSTORE:-}" ] && [ -n "${ANDROID_UPLOAD_KEYSTORE_PASSWORD:-}" ] || {
  echo "::error::Set the ANDROID_UPLOAD_KEYSTORE_* secrets (docs/RELEASING.md)"
  exit 1
}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
keystore="$work/upload.p12"
echo "$KEYSTORE" | base64 --decode > "$keystore"
( umask 077; printf '%s' "$ANDROID_UPLOAD_KEYSTORE_PASSWORD" > "$work/password" )
if ! keytool -list -keystore "$keystore" -storetype PKCS12 -storepass:env ANDROID_UPLOAD_KEYSTORE_PASSWORD -alias orbit >/dev/null 2>&1; then
  echo "::error::Android upload keystore or password is invalid"
  exit 1
fi
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/usr/local/lib/android/sdk}}
tools=$(ls -d "$sdk"/build-tools/* | sort -V | tail -1)
mkdir -p "$out"

aab="$out/Orbit-$version-android-$cpu.aab"
cp "$aab_in" "$aab"
zip -q -d "$aab" 'META-INF/*' || true
echo "::notice::Signing the Android App Bundle ($cpu)"
if ! jarsigner -keystore "$keystore" -storetype PKCS12 -storepass:env ANDROID_UPLOAD_KEYSTORE_PASSWORD \
  -sigalg SHA256withRSA -digestalg SHA-256 "$aab" orbit > /dev/null; then
  echo "::error::App Bundle signing failed"
  exit 1
fi
jarsigner -verify "$aab" | grep "jar verified" || {
  echo "::error::The signed bundle does not verify"
  exit 1
}

curl -fsSL --retry 3 -o "$work/bundletool.jar" "$BUNDLETOOL_URL"
echo "$BUNDLETOOL_SHA256  $work/bundletool.jar" | sha256sum -c --quiet || {
  echo "::error::bundletool does not match its checksum"
  exit 1
}
apk="$out/Orbit-$version-android-$cpu.apk"
echo "::notice::Building the universal APK ($cpu)"
java -jar "$work/bundletool.jar" build-apks --bundle="$aab" --output="$work/universal.apks" --mode=universal \
  --ks="$keystore" --ks-key-alias=orbit --ks-pass="file:$work/password" --key-pass="file:$work/password"
unzip -p "$work/universal.apks" universal.apk > "$apk"
certs=$("$tools/apksigner" verify --print-certs "$apk" 2>&1) || {
  echo "$certs"
  echo "::error::The universal APK does not verify"
  exit 1
}
echo "$certs" | grep -E "certificate (DN|SHA-256)" || echo "$certs" | head -20
badging=$("$tools/aapt2" dump badging "$apk")
echo "$badging" | head -1
echo "$badging" | grep -q "^native-code: '$abi'$" || {
  echo "$badging" | grep native-code
  echo "::error::The universal APK's native code is not $abi only"
  exit 1
}
ls -l "$apk" "$aab"
