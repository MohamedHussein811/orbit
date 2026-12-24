#!/bin/bash
# Packages the finished browser for people to install, into dist/:
#   Windows  OrbitSetup-<version>-x64.exe (a setup window around Chromium's per-user installer)
#   macOS    Orbit-<version>-mac-arm64.dmg, signed and notarized when the signing secrets are set
#   Linux    orbit_<version>_amd64.deb and Orbit-<version>-linux-x64.tar.xz
set -euo pipefail
is_windows() { case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) return 0 ;; esac; return 1; }

root=$PWD
product=$(sed -n 's/^PRODUCT_FULLNAME=//p' src/chrome/app/theme/chromium/BRANDING)
version=$(. src/chrome/VERSION && echo "$MAJOR.$MINOR.$BUILD.$PATCH")
dist="$root/dist"
mkdir -p "$dist"
cd src/out/Release

if [ "$(uname)" = "Darwin" ]; then
  if [ -n "${MAC_CERTIFICATE_P12_BASE64:-}" ]; then
    work="$RUNNER_TEMP/signing"
    mkdir -p "$work"
    keychain="$work/orbit.keychain-db"
    keychain_password=$(openssl rand -hex 24)
    echo "$MAC_CERTIFICATE_P12_BASE64" | base64 --decode > "$work/certificate.p12"
    security create-keychain -p "$keychain_password" "$keychain"
    security set-keychain-settings -lut 21600 "$keychain"
    security unlock-keychain -p "$keychain_password" "$keychain"
    security import "$work/certificate.p12" -k "$keychain" -P "$MAC_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
    security set-key-partition-list -S apple-tool:,apple: -s -k "$keychain_password" "$keychain" > /dev/null
    security list-keychains -d user -s "$keychain" $(security list-keychains -d user | tr -d '"')
    echo "$APPLE_NOTARY_KEY_P8_BASE64" | base64 --decode > "$work/notary.p8"
    # Gatekeeper rejects a Developer ID app until it is notarized, so assess the final app below instead.
    cat > "$product Packaging/signing/internal_config.py" <<'EOF'
from signing.chromium_config import ChromiumCodeSignConfig


class InternalCodeSignConfig(ChromiumCodeSignConfig):

    @property
    def run_spctl_assess(self):
        return False
EOF
    # Notarizing a browser takes Apple a long time, and the runner's network can drop meanwhile.
    cat > "$product Packaging/signing/internal_invoker.py" <<'EOF'
import asyncio
import subprocess

from signing import logger, notarize, standard_invoker


class _PatientNotarizer(notarize.Invoker):

    async def get_result(self, uuid, config):
        for attempt in range(40):
            try:
                return await super().get_result(uuid, config)
            except subprocess.CalledProcessError as error:
                if attempt == 39:
                    raise
                logger.warning('Checking notarization %s failed, retrying: %s', uuid, error)
                await asyncio.sleep(30)


class Invoker(standard_invoker.Invoker):

    def __init__(self, *args):
        super().__init__(*args)
        self._notarizer = _PatientNotarizer(*args)
EOF
    rm -rf signed
    python3 "$product Packaging/sign_chrome.py" \
      --input . --output signed --identity "$MAC_SIGNING_IDENTITY" --notarize staple \
      --notary-arg=--key --notary-arg="$work/notary.p8" \
      --notary-arg=--key-id --notary-arg="$APPLE_NOTARY_KEY_ID" \
      --notary-arg=--issuer --notary-arg="$APPLE_NOTARY_ISSUER_ID"
    dmg=$(ls signed/*.dmg | head -1)
    xcrun stapler validate "$dmg"
    mount="$work/mount"
    mkdir -p "$mount"
    hdiutil attach -nobrowse -readonly -mountpoint "$mount" "$dmg" > /dev/null
    xcrun stapler validate "$mount/$product.app"
    spctl --assess -vv "$mount/$product.app"
    hdiutil detach "$mount" > /dev/null
    cp "$dmg" "$dist/$product-$version-mac-arm64.dmg"
    printf '{ "minimumSystemVersion": "%s" }\n' \
      "$(plutil -extract LSMinimumSystemVersion raw "$product.app/Contents/Info.plist")" > "$dist/orbit-mac.json"
    security delete-keychain "$keychain"
    rm -rf "$work"
  else
    staging="$RUNNER_TEMP/dmg"
    rm -rf "$staging"
    mkdir -p "$staging"
    ditto "$product.app" "$staging/$product.app"
    ln -s /Applications "$staging/Applications"
    hdiutil create -volname "$product" -srcfolder "$staging" -ov -format UDZO \
      "$dist/$product-$version-mac-arm64-unsigned.dmg"
  fi
elif is_windows; then
  # A setup window around Chromium's installer, which has none.
  iscc="/c/Program Files (x86)/Inno Setup 6/ISCC.exe"
  [ -x "$iscc" ] || choco install innosetup -y --no-progress > /dev/null
  privacy="$RUNNER_TEMP/orbit-privacy.txt"
  node "$root/tools/chromium/installer/privacy-text.mjs" "$privacy"
  MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*" "$iscc" /Qp "/DVersion=$version" "/DInstaller=$(cygpath -w "$PWD/mini_installer.exe")" \
    "/DBranding=$(cygpath -w "$root/branding")" "/DPrivacy=$(cygpath -w "$privacy")" "/O$(cygpath -w "$dist")" \
    "$(cygpath -w "$root/tools/chromium/installer/orbit.iss")"
  setup="$dist/${product}Setup-$version-x64.exe"
  test -f "$setup"
  # Install it the way a person would, for this user, and check what landed.
  MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*" "$setup" /VERYSILENT /SUPPRESSMSGBOXES /NORESTART "/LOG=$(cygpath -w "$RUNNER_TEMP/orbit-setup.log")"
  grep -i "exit code\|error" "$RUNNER_TEMP/orbit-setup.log" || true
  installed="$(cygpath -u "$LOCALAPPDATA")/NovaTech/$product/Application"
  ls -l "$installed" "$installed/$version"
  test -f "$installed/orbit.exe"
  test -f "$installed/$version/chrome.dll"
  test -f "$installed/$version/resources/orbit_extensions/orbit.crx"
  "$installed/$version/Installer/setup.exe" --uninstall --force-uninstall || true
else
  name=$(echo "$product" | tr '[:upper:]' '[:lower:]')
  tree="$RUNNER_TEMP/$name-package"
  app="$tree/opt/novatech/$name"
  rm -rf "$tree"
  mkdir -p "$app" "$tree/usr/bin" "$tree/usr/share/applications" "$tree/DEBIAN"
  cp chrome chrome_crashpad_handler "$app/"
  cp chrome_sandbox "$app/chrome-sandbox"
  for file in *.pak *.bin *.dat *.so *.so.* *.json; do
    [ -f "$file" ] && cp "$file" "$app/"
  done
  for folder in locales resources MEIPreload WidevineCdm PrivacySandboxAttestationsPreloaded IwaKeyDistribution; do
    [ -d "$folder" ] && cp -r "$folder" "$app/"
  done
  find "$app/locales" -type f ! -name '*.pak' -delete
  cat > "$app/$name" <<EOF
#!/bin/sh
export CHROME_WRAPPER="\$(readlink -f "\$0")"
exec "/opt/novatech/$name/chrome" "\$@"
EOF
  chmod 755 "$app/$name"
  ln -s "/opt/novatech/$name/$name" "$tree/usr/bin/$name"
  for size in 16 24 48 64 128 256; do
    mkdir -p "$tree/usr/share/icons/hicolor/${size}x${size}/apps"
    cp "$root/src/chrome/app/theme/chromium/product_logo_$size.png" \
      "$tree/usr/share/icons/hicolor/${size}x${size}/apps/$name.png"
  done
  cat > "$tree/usr/share/applications/$name.desktop" <<EOF
[Desktop Entry]
Version=1.0
Name=$product
GenericName=Web Browser
Comment=Private, fast web browsing
Exec=/usr/bin/$name %U
Terminal=false
Icon=$name
Type=Application
Categories=Network;WebBrowser;
MimeType=text/html;text/xml;application/xhtml+xml;x-scheme-handler/http;x-scheme-handler/https;
StartupNotify=true
Actions=new-window;new-private-window;

[Desktop Action new-window]
Name=New Window
Exec=/usr/bin/$name

[Desktop Action new-private-window]
Name=New Private Window
Exec=/usr/bin/$name --incognito
EOF

  tar -C "$tree/opt/novatech" -cJf "$dist/$product-$version-linux-x64.tar.xz" "$name"

  chmod 4755 "$app/chrome-sandbox"
  # Orbit's signed package list, so system updates keep Orbit current. A conffile: someone who
  # removes it keeps it removed across updates.
  install -D -m 644 "$root/tools/chromium/linux/orbit.sources" "$tree/etc/apt/sources.list.d/$name.sources"
  install -D -m 644 "$root/tools/chromium/linux/orbit-archive-keyring.asc" "$tree/usr/share/keyrings/$name-archive-keyring.asc"
  echo "/etc/apt/sources.list.d/$name.sources" > "$tree/DEBIAN/conffiles"
  size=$(du -sk "$tree/opt" | cut -f1)
  cat > "$tree/DEBIAN/control" <<EOF
Package: $name-browser
Version: $version
Architecture: amd64
Maintainer: NovaTech
Installed-Size: $size
Section: web
Priority: optional
Provides: www-browser
Depends: libasound2t64 | libasound2, libatk-bridge2.0-0t64 | libatk-bridge2.0-0, libatk1.0-0t64 | libatk1.0-0, libc6, libcairo2, libcups2t64 | libcups2, libdbus-1-3, libdrm2, libexpat1, libgbm1, libglib2.0-0t64 | libglib2.0-0, libgtk-3-0t64 | libgtk-3-0, libnspr4, libnss3, libpango-1.0-0, libx11-6, libxcb1, libxcomposite1, libxdamage1, libxext6, libxfixes3, libxkbcommon0, libxrandr2, xdg-utils
Description: $product web browser
 A private, fast web browser by NovaTech, built on Chromium, with built-in
 ad and tracker blocking.
EOF
  dpkg-deb --root-owner-group -Zxz --build "$tree" "$dist/${name}_${version}_amd64.deb"
  rm -rf "$tree"

  # The built-in extension, signed with Orbit's key, for Shields updates between releases.
  extensions="$root/src/chrome/browser/resources/orbit_extensions"
  cp "$extensions/orbit.crx" "$dist/orbit-extension.crx"
  cp "$extensions"/*.json "$dist/orbit-extension.json"
fi

cd "$dist"
ls -lh
