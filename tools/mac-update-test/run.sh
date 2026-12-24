#!/bin/bash
# Tests the Mac updater's install step (chromium/overlay/chrome/browser/orbit_update_install_mac.mm)
# with two published, signed releases: installs the older one, keeps it running, replaces it with
# the newer one, and checks what a person would notice. Needs macOS on Apple silicon; writes to
# /Applications, so it refuses to run where Orbit is already installed.
#   run.sh <folder with the two disk images> <older version> <newer version>
set -uo pipefail
images=$1; old=$2; new=$3
root=$(cd "$(dirname "$0")/../.." && pwd)
app=/Applications/Orbit.app
[ ! -e "$app" ] || { echo "Orbit is already installed here"; exit 2; }
work=$(mktemp -d)
failed=0
check() { if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FAIL  $1: got '$2', expected '$3'"; failed=1; fi; }
version_of() { plutil -extract CFBundleShortVersionString raw "$1/Contents/Info.plist"; }
image() { echo "$images/Orbit-$1-mac-arm64.dmg"; }

tool="$work/orbit-update"
clang++ -std=c++20 -fobjc-arc -Wall -Wextra -Werror -mmacosx-version-min=13.0 -I "$root/chromium/overlay" \
  "$root/tools/mac-update-test/main.mm" "$root/chromium/overlay/chrome/browser/orbit_update_install_mac.mm" \
  -framework Foundation -framework Security -o "$tool" || exit 1

mkdir "$work/mount"
hdiutil attach -nobrowse -readonly -mountpoint "$work/mount" "$(image "$old")" > /dev/null
ditto "$work/mount/Orbit.app" "$app"
hdiutil detach "$work/mount" > /dev/null
check "older version installed" "$(version_of "$app")" "$old"
check "a signed app can be replaced" "$("$tool" can-replace "$app")" yes

echo "      signing rule: $(codesign -d -r- "$app" 2> /dev/null)"
codesign -dvv "$app" 2>&1 | grep "^Identifier\|^TeamIdentifier\|^Signature" | sed 's/^/      /'
marks() { xattr -r "$1" 2> /dev/null | awk '{print $NF}' | sort | uniq -c | tr '\n' ' '; }
strict() { codesign --verify --deep --strict "$1" 2>&1 | head -1; }
echo "      file marks after ditto: $(marks "$app")"
echo "      strict check after ditto: $(strict "$app")"

echo "--- refusals leave the app as it was"
before=$(codesign -dvvv "$app" 2>&1 | grep ^CDHash=)
chmod u-w "$app"; check "an app this user cannot write" "$("$tool" can-replace "$app")" no; chmod u+w "$app"
mkdir "$work/unsigned"; ditto "$app" "$work/unsigned/Orbit.app"
codesign --remove-signature "$work/unsigned/Orbit.app"
check "an unsigned app" "$("$tool" can-replace "$work/unsigned/Orbit.app")" no

make_image() { hdiutil create -volname Orbit -srcfolder "$1" -ov -format UDZO "$2" > /dev/null; }
mkdir "$work/changed"
hdiutil attach -nobrowse -readonly -mountpoint "$work/mount" "$(image "$new")" > /dev/null
ditto "$work/mount/Orbit.app" "$work/changed/Orbit.app"
echo "      file marks in the newer image: $(marks "$work/mount/Orbit.app")"
echo "      strict check in the newer image: $(strict "$work/mount/Orbit.app")"
hdiutil detach "$work/mount" > /dev/null
echo changed > "$work/changed/Orbit.app/Contents/Resources/changed.txt"
make_image "$work/changed" "$work/changed.dmg"
echo "      changed app: $("$tool" replace "$work/changed.dmg" "$app" "$new" "$old")"
check "a changed app is refused" "$(version_of "$app")" "$old"

rm "$work/changed/Orbit.app/Contents/Resources/changed.txt"
xattr -cr "$work/changed/Orbit.app"
codesign --force --deep --sign - "$work/changed/Orbit.app" 2>&1 | tail -2
check "the test app has another signer" "$(codesign -dvv "$work/changed/Orbit.app" 2>&1 | grep ^Signature)" "Signature=adhoc"
make_image "$work/changed" "$work/other.dmg"
echo "      other signer: $("$tool" replace "$work/other.dmg" "$app" "$new" "$old")"
check "another signer is refused" "$(version_of "$app")" "$old"

echo "      wrong version: $("$tool" replace "$(image "$new")" "$app" 999.0.0.0 "$old")"
check "an unexpected version is refused" "$(version_of "$app")" "$old"
echo "not an image" > "$work/broken.dmg"
echo "      broken image: $("$tool" replace "$work/broken.dmg" "$app" "$new" "$old")"
check "a broken image is refused" "$(version_of "$app")" "$old"
check "signature unchanged" "$(codesign -dvvv "$app" 2>&1 | grep ^CDHash=)" "$before"

echo "--- replace the running app"
port=9333
start() {
  "$app/Contents/MacOS/Orbit" --headless=new --remote-debugging-port=$port --user-data-dir="$work/$1" \
    --no-first-run about:blank > "$work/$1.log" 2>&1 &
  pid=$!
  for _ in $(seq 60); do curl -sf "http://127.0.0.1:$port/json/version" > /dev/null && return 0; sleep 1; done
  echo "FAIL  the browser does not answer"; tail -20 "$work/$1.log"; failed=1; return 1
}
running() { curl -sf "http://127.0.0.1:$port/json/version" | grep -o '"Browser": *"[^"]*"' | grep -o '[0-9.]*[0-9]'; }
tabs() { pgrep -f "$app.*--type=renderer" | wc -l | tr -d ' '; }
open_tab() {
  curl -sf -X PUT "http://127.0.0.1:$port/json/new?data:text/html,%3Ctitle%3E$1%3C/title%3E%3Cscript%3Edocument.title%2B%3D%27-works%27%3C/script%3E" > /dev/null
  for _ in $(seq 20); do curl -sf "http://127.0.0.1:$port/json" | grep -q "\"title\": \"$1-works\"" && { echo yes; return; }; sleep 1; done
  echo no
}

if start first; then
  sleep 5
  check "older version runs" "$(running)" "$old"
  check "a tab opens before the update" "$(open_tab before)" yes
  tabs_before=$(tabs)
  xattr -w com.apple.quarantine "0081;00000000;Orbit;" "$(image "$new")"
  begin=$(date +%s)
  check "replace" "$("$tool" replace "$(image "$new")" "$app" "$new" "$old")" replaced
  echo "      took $(($(date +%s) - begin)) s"
  check "newer version on disk" "$(version_of "$app")" "$new"
  check "older version still running" "$(running)" "$old"
  for tab in one two three; do check "tab $tab opens after the update" "$(open_tab $tab)" yes; done
  if [ "$(tabs)" -ge $((tabs_before + 2)) ]; then echo "ok    new tab processes start ($tabs_before, then $(tabs))"
  else echo "FAIL  no new tab processes ($tabs_before, then $(tabs))"; failed=1; fi
  codesign --verify --verbose=2 "$pid" && echo "ok    the running app's signature is valid" || { echo "FAIL  running signature"; failed=1; }
  kill "$pid"; wait "$pid" 2> /dev/null
fi

echo "--- the replaced app"
echo "      file marks: $(marks "$app")"
codesign --verify --deep --strict "$app" && echo "ok    signature, every nested part" || { echo "FAIL  signature"; failed=1; }
spctl --assess -vv "$app" 2>&1 | grep -v "^origin"
spctl --assess "$app" && echo "ok    Gatekeeper accepts it" || { echo "FAIL  Gatekeeper"; failed=1; }
xcrun stapler validate -q "$app" && echo "ok    notarization ticket" || { echo "FAIL  ticket"; failed=1; }
check "no quarantine mark left" "$(xattr -r "$app" 2> /dev/null | grep -c quarantine)" 0
ls "$app/Contents/Frameworks/Orbit Framework.framework/Versions"
check "no disk image left mounted" "$(hdiutil info | grep -c /image$)" 0
if start second; then
  check "newer version runs" "$(running)" "$new"
  check "a tab opens in it" "$(open_tab again)" yes
  kill "$pid"; wait "$pid" 2> /dev/null
fi

rm -rf "$app" "$work"
exit $failed
