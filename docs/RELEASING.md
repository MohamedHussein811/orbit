# Building and releasing

This describes the process as it stands. Steps marked "not built" do not exist yet.

## Build

Builds run on GitHub's runners through `.github/workflows/browser-windows.yml`, `browser-mac.yml` and `browser-linux.yml`, on pushes to the `fork` and `design` branches that touch the browser. Each workflow chains stages of `chromium-stage.yml`, because one runner job is limited in time. A stage can continue from a stage saved by an earlier run (`resume_run`), so a small change recompiles only what depends on it. That only works within one Chromium version: the archive's file dates do not show every file that changed between versions, so old objects would link with new source. A stage refuses a restored build of another version, and a Chromium update builds from scratch.

Each stage downloads and verifies the Chromium source, builds and signs the built-in extension, applies Orbit's changes with `tools/chromium/apply-fork.py`, compiles, and saves its state. The last stage runs `tools/chromium/smoke.sh`, which starts the browser and runs `tools/chromium/check-browser.mjs`.

## Test

```sh
npm run typecheck
npm run test:unit
node tools/chromium/check-browser.mjs <path to a built Orbit> kceipbaiojomdibnboffoieecidpfdck
node tools/chromium/window-shots.mjs <orbit.exe> <out folder> en dark,light
```

`window-shots.mjs` captures Orbit's own windows on Windows for design review.

## Chromium updates

The Chromium version is pinned in `.github/workflows/chromium-stage.yml` (`CHROMIUM_VERSION`). `.github/workflows/engine-watch.yml` runs every Monday: it takes the newest stable version that Windows, macOS and Linux all have, applies Orbit's patch series to that source, and then either opens a pull request into `design` that moves the pin (merging starts the builds) or opens an issue naming the patches that no longer apply. Security fixes should ship within days, so release soon after such a pull request builds green. A new major version can also need newer build tools; check its first build closely.

## Filter list updates

`.github/workflows/filters-update.yml` runs weekly and opens a pull request with new rules in `filters/rules`. It refuses a list that looks truncated. Check the rule counts in `filters/rules/meta.json` for a large unexplained drop, then merge when CI passes.

## Packaging, signing and release

The last build stage runs `tools/chromium/package.sh` after the browser check and keeps the result as the `orbit-package-<system>` artifact for 30 days:

| System | Package | Notes |
| --- | --- | --- |
| Windows | `OrbitSetup-<version>-x64.exe` | A setup window (`tools/chromium/installer/orbit.iss`) around Chromium's installer (`mini_installer`). Installs for the current user into `%LOCALAPPDATA%\NovaTech\Orbit`, no administrator rights. Code-signed in the release workflow when signing is set up |
| macOS | `Orbit-<version>-mac-arm64.dmg` | Signed with Chromium's `sign_chrome.py` and notarized when the signing secrets below are set; otherwise `-unsigned.dmg` |
| Linux | `orbit_<version>_amd64.deb`, `Orbit-<version>-linux-x64.tar.xz` | Installs to `/opt/novatech/orbit` with `/usr/bin/orbit`, a desktop entry, icons, and Orbit's apt package list (`/etc/apt/sources.list.d/orbit.sources`, key in `/usr/share/keyrings`) |

The Linux job also keeps the signed built-in extension (`orbit-extension.crx`).

### macOS signing secrets

Set these repository secrets to sign and notarize the disk image. Without them the build still produces an unsigned one.

| Secret | Value |
| --- | --- |
| `MAC_CERTIFICATE_P12_BASE64` | The Developer ID Application certificate and its private key, exported as .p12, then base64 |
| `MAC_CERTIFICATE_PASSWORD` | The .p12 export password |
| `MAC_SIGNING_IDENTITY` | The certificate's name, such as `Developer ID Application: NovaTech (TEAMID)` |
| `APPLE_NOTARY_KEY_P8_BASE64` | An App Store Connect API key (.p8), base64 |
| `APPLE_NOTARY_KEY_ID` | That key's id |
| `APPLE_NOTARY_ISSUER_ID` | The issuer id shown with App Store Connect API keys |

### Windows signing

The release workflow signs `OrbitSetup-<version>-x64.exe`, the one file people download and the updater runs. The first of these that is set up is used; with neither, the setup stays unsigned and the release notes say so.

**SignPath Foundation** (free for open source; the publisher shown is "SignPath Foundation"). It declined Orbit in November 2026 because the project had too few outside signals (stars, contributors, articles); it accepts a new application once Orbit is better known. Apply at https://signpath.org/apply. Their rules ask for the code signing policy in the README (present), MFA on GitHub and SignPath for everyone on the team, a privacy policy shown during setup (the welcome page links [PRIVACY.md](../PRIVACY.md) and the setup has an automatic updates choice), and manual approval of every signing request. Once approved, create in SignPath a project with a GitHub Actions trusted build system, an artifact configuration that signs the PE file inside the uploaded zip, and a release signing policy, then set:

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `SIGNPATH_API_TOKEN` | An API token of a SignPath CI user that may submit to the policy |
| Variable | `SIGNPATH_ORGANIZATION_ID` | The organization id |
| Variable | `SIGNPATH_PROJECT_SLUG` | The project slug, such as `orbit` |
| Variable | `SIGNPATH_SIGNING_POLICY_SLUG` | Such as `release-signing` |
| Variable | `SIGNPATH_ARTIFACT_CONFIGURATION_SLUG` | Such as `orbit-setup` |

The workflow waits up to five hours for an approver.

**A certificate of your own** (if SignPath declines; OV certificates cost about $200 to $400 a year and keep their private key on a token or in a cloud service): set `WINDOWS_CERTIFICATE_PFX_BASE64` (the .pfx, base64) and `WINDOWS_CERTIFICATE_PASSWORD`. The workflow signs with osslsigncode and a DigiCert timestamp. Certificate authorities no longer hand out code signing keys as files, so in practice the certificate lives on a token or in a cloud service (Certum SimplySign, SSL.com eSigner, Azure Artifact Signing), and the workflow needs a signing step for that service instead.

### Update keys

Two keys sign what installed copies trust. Their private parts are repository secrets and never leave them; their public parts are in the repository.

| Secret | Public part | Signs |
| --- | --- | --- |
| `ORBIT_UPDATE_KEY` | `chromium/update-key.pub`, built into the browser | `orbit-update.json`, the updaters' feed (Ed25519) |
| `ORBIT_APT_KEY` | `tools/chromium/linux/orbit-archive-keyring.asc`, shipped in the .deb | The apt package list (OpenPGP, Ed25519) |

Losing a private key means installed copies can no longer be updated by that route; keep an offline backup. Replacing a key needs a release that ships the new public part, signed with the old key.

### Version numbers

Every release must carry a higher browser version, or installers treat it as already installed. Orbit puts its release number in the version's second part: `chromium/ORBIT_RELEASE` holds it, and `apply-fork.py` writes it into `chrome/VERSION` (157.**1**.8103.78). Raise it by one before the builds of each release.

### Publishing a release

Run the **Release** workflow by hand with a tag (`vX.Y.Z`) and the run ids of green Windows, Mac and Linux builds of the same commit. It downloads their packages, runs `tools/release-files.mjs` and publishes a GitHub Release with:

- the installers and Linux packages,
- `orbit-extension.crx` and `orbit-extension-updates.xml`: the built-in extension's `update_url` points at `releases/latest/download/orbit-extension-updates.xml`, so installed copies get new Shields rules from each release without reinstalling. Updates must be signed with the same extension key (`ORBIT_EXTENSION_KEY`), and the extension version is the commit count, so it always increases,
- `latest.json`: the new tab page checks it once a day (Orbit privacy page, "Orbit updates", on by default) and shows a note when a release carries a newer browser,
- `orbit-update.json` and `orbit-update.json.sig`: the updaters' feed, signed with `ORBIT_UPDATE_KEY`: the Windows setup (version, address, size, SHA-256), the signed Mac disk image (the same, and the oldest macOS it runs on) and the Android APKs (version code, address, size, SHA-256 per CPU),
- `Packages`, `Packages.gz`, `Release`, `InRelease`, `Release.gpg`: a flat apt repository signed with `ORBIT_APT_KEY` (`tools/apt-repo.sh`), served from `releases/latest/download/`,
- `SHA256SUMS.txt` for every file.

### Shields rules between releases

To send new Shields rules without a browser release, branch `fix/shields-<version>` from the released tag, change only what the fix needs, rebuild the rules (`node tools/filters.mjs update`) and set `RELEASE` in `.github/workflows/extension-update.yml`. Pushing the branch builds and signs the extension and tries the update in the released browser (`tools/chromium/check-extension-update.mjs`); it publishes nothing. Then add the files of its `orbit-extension-update` artifact to that release, `orbit-extension-updates.xml` last, and run the workflow again to check the published update. The next browser release must have a higher extension version (the commit count).

### Android files in a release

With `android_run` (a green **Orbit browser (Android arm64)** build of the same commit), the release also carries `Orbit-<version>-android-arm64.apk`: `tools/android/sign.sh` signs the build's App Bundle with the Android upload key and has bundletool build one universal APK from it, about half the size of Chromium's own APK. With `android_x64_run` (a green **Orbit browser (Android)** x64 build of the same commit) it also carries `Orbit-<version>-android-x64.apk` for x86_64 devices such as Chromebooks. The feed lists each APK with its version code, and the signed bundles are kept as the `orbit-android-bundles` artifact.

## Phones

Orbit for Android is published on GitHub Releases and novatecheg.com/orbit, not on Google Play. The App Store account belongs to Runovate LLC, which publishes the iPhone app NovaTech builds. Package and bundle id: `org.novatech.orbit`.

### Android

- `browser-android.yml` builds x64: the emulator check (installs the APK and APKs made from the x64 bundle, opens a page, checks the app name, that the built-in extension runs and that H.264 and AAC play) and the x64 bundle. `browser-android-arm64.yml` builds the arm64 APK and bundle, and signs a universal APK from the bundle as the `orbit-android-signed` artifact for testing on a phone. Both run on pushes that change `tools/android/`. x86 devices can also run arm64 code through translation, which crashes Orbit at launch, so the x64 build has the higher versionCode.
- The versionCode is `{BUILD}{PATCH}{slot}` with slot = 2 x (release + `EXTRA_UPLOADS` in `tools/android/args.sh`) + 0 for arm64 or 1 for x64 (157.9.8103.78 gives 810307822 and 810307823). Android installs an update only with a higher code, so it must grow with every release.
- Secrets: `ANDROID_UPLOAD_KEYSTORE_BASE64` (PKCS12 keystore, key alias `orbit`) and `ANDROID_UPLOAD_KEYSTORE_PASSWORD`. Play App Signing re-signs Play installs with Google's key, so an APK from GitHub and one from Play cannot update each other; uninstall one to switch.

### iPhone

- `ios.yml` builds and tests on the simulator for every change in `ios/`. With the repository variable `IOS_TESTFLIGHT` set to `on`, a passing build is signed (automatic signing through the Admin App Store Connect key in `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8_BASE64`, team from `MAC_SIGNING_IDENTITY`) and uploaded to TestFlight, build number = run number.
- The key needs the Admin role (the notary key is Developer and cannot create distribution certificates). App record: "Orbit: Private Web Browser".

## How installed copies update

- **Windows** (`orbit-updater.patch`): four minutes after start and then every five hours, a per-user install downloads `orbit-update.json` and its signature from the latest release, checks the signature against the key built into Orbit, and when the feed names a newer version than both the running and the installed one, downloads the setup, checks its size and SHA-256, and runs it with `/VERYSILENT`. Chromium's installer puts the new version next to the running one. Off with `--disable-background-networking`, for system-wide installs, and when the setup's "Keep Orbit up to date automatically" box was cleared (`HKCU\Software\NovaTech\Orbit Update`, `Enabled` = 0).
- **Android** (`orbit-android-updater.patch`): when Orbit starts, and when it comes back to the screen more than five hours after the last check, it reads `orbit-update.json` from the latest release. When the entry for its CPU has a higher version code, the menu button shows Chromium's update badge and the menu offers "Update Orbit"; Settings > About Orbit shows the state. The APK downloads in the background on unmetered networks (on mobile data when the person taps Update), resumes after interruptions, and must match the feed's size and SHA-256, Orbit's package name, the version code and the installed app's signing certificate. PackageInstaller then installs it with Android's confirmation when the person taps Update. On Android 12 and later Orbit also asks Android to install it without a confirmation while Orbit is in the background, which Android allows only when Orbit installed the running version itself. Android refuses an update with another signer or a lower version code.
- **Linux**: apt updates Orbit with the rest of the system from the signed package list.
- **All systems**: Orbit watches the installed version (Chromium does this only for Google Chrome) and, once a newer one is installed, the menu offers to relaunch.
- **macOS** (`orbit_updater_mac.mm`, `orbit_update_install_mac.mm`): the same feed, schedule and checks as Windows, with the `mac` entry: the signed disk image, its size, SHA-256 and the oldest macOS it runs on. The app in the disk image must satisfy the installed app's own signing requirement. It is prepared in a temporary folder on the same volume together with a copy of the running version's framework, which open windows still start tabs from, and swapped with the installed app in one step. Copies that are unsigned, or that this user cannot write, do not update themselves. `mac-update-check.yml` runs the install step on a Mac with two published releases.
