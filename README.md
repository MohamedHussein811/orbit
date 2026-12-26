# Orbit

Orbit is a free, private web browser by NovaTech that blocks ads and trackers. It is built on Chromium for Windows, macOS, Linux and Android, with a separate app for iPhone and iPad. It has no ads, no analytics and no AI features.

![Orbit's new tab page on Windows](docs/images/new-tab.jpg)

## Download

| System | Get Orbit |
| --- | --- |
| Windows 10 and 11 (x64) | [Setup (`OrbitSetup-…-x64.exe`)](https://github.com/MohamedHussein811/orbit/releases/latest) |
| macOS 13 or later (Apple silicon) | [Disk image (`…-mac-arm64.dmg`)](https://github.com/MohamedHussein811/orbit/releases/latest) |
| Linux (x64) | [Debian and Ubuntu package (`…_amd64.deb`) or archive (`…-linux-x64.tar.xz`)](https://github.com/MohamedHussein811/orbit/releases/latest) |
| Android 10 or later | [App (`…-android-arm64.apk`)](https://github.com/MohamedHussein811/orbit/releases/latest) |
| iPhone and iPad (iOS 17 or later) | [App Store](https://apps.apple.com/us/app/orbit-private-web-browser/id6836459441) |

Windows shows a warning about an unknown publisher the first time: choose **More info**, then **Run anyway** ([why](#code-signing-policy)). On Android, allow your browser or file manager to install apps when asked.

**Status: early releases.** Orbit is young software: read [docs/KNOWN_LIMITS.md](docs/KNOWN_LIMITS.md) first, and [report problems](https://github.com/MohamedHussein811/orbit/issues).

<p>
  <img src="docs/images/settings.jpg" alt="Orbit's settings on Windows" width="70%">
  <img src="docs/images/iphone.jpg" alt="Orbit on iPhone" width="19%">
</p>

## What exists today

- Chromium 160 built from Google's source archive with Orbit's changes on top (`chromium/`), on GitHub's free runners for Windows, macOS, Linux and Android. The iPhone app (`ios/`) uses Apple's WebKit.
- Orbit's name, logo, color palette, pill-shaped tabs and toolbar icons, and `orbit://` addresses for internal pages.
- Privacy defaults: no search suggestions sent while typing, secure DNS through Quad9, HTTPS-only mode, no prediction, translation or sign-in, AI and advertising web APIs off, no background apps after the last window closes. Google is the default search engine; DuckDuckGo, Bing, Ecosia, Brave Search and Startpage are built in.
- A built-in extension with the new tab page (black hole video, Orbit Gallery videos by category, the person's own background or a color, search with a choice of engine, favorite or frequently visited sites, protection counts, weather, notes) and Shields, which blocks ads, trackers and listed threats with Chromium's own rule engine, removes YouTube's video ads, and lists what it blocked on each page.
- A privacy page for fingerprinting protection levels, WebRTC handling, AMP pages, tracking links, extra filter lists, social media blocks, private windows, clearing data at startup and history cleanup.

## Updates

- **Windows:** Orbit checks its releases on GitHub every few hours and installs a newer version in the background; the menu then offers to relaunch. The update feed is signed with Orbit's own key, and each download is checked against it before it runs. Setup has a choice to turn this off.
- **Linux (.deb):** the package adds Orbit's signed package list to apt, so the system's updates keep Orbit current.
- **Android:** Orbit checks the same releases, downloads a newer version and asks before installing it. The iPhone app updates through the App Store.
- **macOS:** the same signed feed. Orbit replaces its own app in the background, only with one signed by the same developer, and the menu then offers to relaunch. This starts with updates from 1.0.11; earlier versions need one last manual download. To turn it off: `defaults write org.novatech.orbit OrbitAutomaticUpdates -bool NO`.
- New Chromium releases are checked weekly, and Orbit moves to them when its changes still apply.

## Known limits

- **Video:** H.264 and AAC play through the operating system on Windows and macOS, not on Linux. Details in [docs/VIDEO.md](docs/VIDEO.md).
- More in [docs/KNOWN_LIMITS.md](docs/KNOWN_LIMITS.md).

## Build

Chromium is too large to compile on a typical PC, so it builds on CI in chained stages (`.github/workflows/browser-*.yml`). How the changes are applied is described in [chromium/README.md](chromium/README.md), the design in [chromium/DESIGN.md](chromium/DESIGN.md).

## Test

```sh
npm ci
npm run typecheck
npm run test:unit
node tools/chromium/check-browser.mjs <path to a built Orbit> kceipbaiojomdibnboffoieecidpfdck
```

`check-browser.mjs` starts the built browser on a temporary profile and checks its defaults, the built-in extension and the new tab page through the DevTools protocol. CI runs it after each build.

## Layout

| Path | Contents |
| --- | --- |
| `chromium/` | Orbit's Chromium changes: overlay files, patches, design system |
| `ios/` | The iPhone and iPad app |
| `extension/` | Built-in extension: new tab page, Shields, privacy page |
| `filters/` | Filter list sources and the compiled blocking rules |
| `branding/` | The logo and its icon sizes |
| `tools/` | Build, filter, design and check scripts |
| `tests/` | Unit tests for the tools |

## Security

See [SECURITY.md](SECURITY.md) to report a vulnerability. What Orbit sends and where is in [PRIVACY.md](PRIVACY.md).

## Code signing policy

Every Orbit package is built by GitHub Actions from this repository. Nothing is built or signed on a personal machine.

- **macOS:** the app and disk image are signed with an Apple Developer ID certificate in the build workflow and notarized by Apple.
- **Windows:** Orbit is a free project and its setup is not code-signed, so Windows does not know the publisher. The first time you run it, "Windows protected your PC" appears: choose **More info**, then **Run anyway**. To make sure the file is Orbit's own, compare its SHA-256 with `SHA256SUMS.txt` on the release page. Later updates are checked against Orbit's own signing key.
- **Linux:** the apt package list is signed with Orbit's own key, which the .deb installs.

- Committers and reviewers: [MohamedHussein811](https://github.com/MohamedHussein811)
- Approvers: [MohamedHussein811](https://github.com/MohamedHussein811)

Privacy: Orbit does not send information to other networked systems except as described in [PRIVACY.md](PRIVACY.md): update checks, and services a person turns on or asks for.

## License

Orbit's own code is under the [Mozilla Public License 2.0](LICENSE). Third-party licenses are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
