# Orbit's Chromium changes

Orbit is built from Google's official Chromium source archive, with these changes applied on top by
`tools/chromium/apply-fork.py`:

| Path | What |
| --- | --- |
| `overlay/` | Files copied over the source tree at the same paths: the `BRANDING` file, Orbit's logos in place of the unbranded Chromium ones, and the build target that ships the built-in extension |
| `patches/` | Source patches, applied in the order listed in `series` |
| `mac-icons/` | Logo sizes used to rebuild the macOS asset catalog (`Assets.car`) during the build |

The script also renames the product in Chromium's branded strings (`chromium_strings.grd`,
`components_chromium_strings.grd`) and in their translations, keeping each translation matched to
its renamed message. "The Chromium Authors" and ChromiumOS names stay as they are, except on
`orbit://version`, where the company reads NovaTech and the copyright line reads "NovaTech and The
Chromium Authors". That page's logo and tab icon come from `overlay/components/resources`.

## Patches

| Patch | What |
| --- | --- |
| `orbit-names.patch` | Orbit's own data folders and Windows registration names, so Orbit and Chromium can be installed side by side |
| `orbit-builtin-extension.patch` | Installs the extensions in `resources/orbit_extensions` into every profile as built-in extensions: always on, not removable, pinned to the toolbar once, and without the "an extension changed your new tab page" prompt |
| `orbit-settings.patch` | Removes Settings parts for Google services Orbit does not use: the AI page, Safety Check, Privacy Guide, Google's Safe Browsing section, the password leak check, sync and Google services rows, and the "Get help" link |
| `orbit-privacy-defaults.patch` | Default settings (secure DNS through Quad9, HTTPS only, no Safe Browsing pings to Google, no prediction, translation or sign-in, no extensions that other programs registered for Chrome or Chromium), default switches and disabled AI and advertising web APIs, no warning about missing Google API keys, light or dark following the device, and DuckDuckGo as the default search engine even though Google is in the list |
| `orbit-theme.patch` | Orbit's color palette for the whole browser in place of Chromium's default one (generated into `overlay/ui/color/orbit_palette.inc` by `tools/design/tokens.mjs`). Settings keeps Chromium's Light, Dark and Device modes |
| `orbit-pages.patch` | Orbit's palette for error pages, security warnings and the private window page |
| `orbit-scheme.patch` | The address bar shows internal pages as `orbit://`, and Orbit's own extension pages as `orbit://<page>` (such as `orbit://privacy`); a typed `orbit://` address opens them, and address bar suggestions for internal pages read `orbit://` too. Web pages cannot open internal pages with either scheme |
| `orbit-tabs.patch` | Tabs are pills that float in the tab strip, the active tab included, with no separator lines |
| `orbit-window.patch` | Two rows on one surface: tabs above, the toolbar below, both in the frame color, which stays the same when the window is inactive, so the active tab stands out as a pill. A rail on the leading edge below the rows holds Orbit's mark and Home, Privacy, Bookmarks (side panel), History, Downloads, Notes (side panel) and Settings, and the page has a rounded corner where it meets them. Side panels open below the toolbar. Also turns on Chromium's 2026 WebUI refresh by default |
| `orbit-installer.patch` | On Windows the browser is `orbit.exe` (its file, version info, installer file names, App Paths entry and tile manifest), and Chromium's installer carries Orbit's built-in extension |
| `orbit-media.patch` | Windows and macOS: H.264 through the GPU's D3D11 decoder or VideoToolbox, AAC through Media Foundation or AudioToolbox, with Chromium's FFmpeg reading MP4. `tools/chromium/args.sh` turns on proprietary codecs for both |
| `orbit-error-page.patch` | Error pages show Orbit's ring with its satellite drifted away instead of Chromium's pixel picture. The offline game keeps its art |
| `orbit-shields-counts.patch` | Lets Orbit's built-in extension (and no other) receive the rule-match events Shields counts blocks with, which Chromium otherwise gives only to unpacked extensions |
| `orbit-behavior.patch` | Orbit's disabled web features go to page processes only (no unsupported-flag bar), background apps stop with the last window unless turned on, and the menu does not ask to turn Safe Browsing back on. Also sets Orbit's default to continue where the person left off, adds Brave Search and Startpage to the search engines, and refreshes the address bar's search engine icon when the engine changes |
| `orbit-updater.patch` | Every system watches the installed version and offers to relaunch once a newer one is installed (Chromium does this only for Google Chrome). Windows per-user installs update themselves from Orbit's signed release feed (`chrome/browser/orbit_updater_win.cc`, key in `update-key.pub`); see [docs/RELEASING.md](../docs/RELEASING.md) |
| `orbit-search.patch` | `chrome.search.getDefault()` and `chrome.search.setDefault(keyword)` for Orbit's built-in extension only, so the new tab page's "Search with" choice is also the address bar's search engine. Also `chrome.search.getStartup()` and `chrome.search.setStartup(settings)`, the same choice as Settings > On startup, for the new tab page's Startup section |
| `orbit-import.patch` | The import dialog (Settings > Import bookmarks and settings) lists browsers built on Chromium, one entry per profile: Chrome, Edge, Brave, Opera, Opera GX, Vivaldi, Chromium and others found in their usual folders. It reads their bookmarks and history files (`overlay/chrome/utility/importer/chromium_importer.cc`); history needs that browser closed. Passwords stay out of reach, since those browsers encrypt them for themselves |
| `orbit-safety.patch` | Settings > Privacy and security > Security shows a Safe Browsing section that opens Orbit's own Safe Browsing choice on its privacy page (Shields' threat lists), since Google Safe Browsing does not work in Orbit |
| `orbit-preconnect.patch` | While a search is typed in the address bar, opens a connection to that search engine at most once every eight seconds, so results load sooner after Enter. Nothing typed is sent early; Chromium's search prefetch and prerender stay off |
| `orbit-menu.patch` | Settings > Appearance > Customize menu: a switch for each row of the browser menu |
| `orbit-system.patch` | Settings > System: close the window with its last tab, warn before closing a window with several tabs, and the reminder to press Esc in full screen |
| `orbit-opt-out.patch` | Global Privacy Control is on by default, with its switch in every region |
| `orbit-direct-links.patch` | Tracking links that carry their destination open it without contacting the tracker (`chrome/browser/orbit_direct_links.cc`) |
| `orbit-languages.patch` | Sites are told one language, in the header and in scripts, unless the switch on Orbit's privacy page is off |
| `orbit-recall.patch` | Windows treats tabs as private, which keeps them out of Microsoft Recall, with a switch on Orbit's privacy page |
| `orbit-clean-links.patch` | "Copy clean link" in the page menu when a link has tracking parameters, and addresses that a site puts on the clipboard lose theirs (`chrome/browser/orbit_clean_links.cc`) |
| `orbit-private-windows.patch` | Private windows can have a search engine of their own, and a switch for auto-fill |
| `orbit-page-info.patch` | Site information has a row with what Shields blocked on the page |
| `orbit-tab-options.patch` | Settings for tabs: close buttons, closing with the middle mouse button, muting from the speaker icon, and a tab strip that scrolls |
| `orbit-window-tabs.patch` | "Bring all tabs to this window" in the tab menu, and pinned tabs that follow into other windows when turned on |
| `orbit-linked-split.patch` | Split view can be linked: links from one view open in the other |
| `orbit-workspaces.patch` | A menu row that opens Orbit's workspaces page, where open windows are saved and opened again |
| `orbit-focus-mode.patch` | Focus mode: the toolbar, bookmarks bar and rail hide. The toolbar and bookmarks bar come back over the page while the pointer rests at the top of the window |
| `orbit-screenshot.patch` | Saves the visible area or the full page as PNG, from the menu or a toolbar button |
| `orbit-shortcuts.patch` | Settings > System > Keyboard shortcuts on Windows and Linux: change, remove and restore the browser's shortcuts |
| `orbit-search-engines.patch` | Orbit's six search engines in every country, Google first and default |
| `orbit-containers.patch` | Tabs with their own cookies and site data (`chrome/browser/orbit_containers`). `docs/KNOWN_LIMITS.md` lists what they do not cover |
| `orbit-leftovers.patch` | No feedback or reports to Google, Help opens Orbit's own page, and the remaining Google rows Orbit does not use are gone |
| `orbit-checks.patch` | Problems that Chromium only reports in Chrome are only reported in Orbit too, instead of closing the browser on Windows and Android |

`ORBIT_RELEASE` holds Orbit's release number, which `apply-fork.py` writes into the version's second part so each release is newer than the last.

Defaults change only the default value. A choice made in Settings still wins.

## Built-in extension

The dashboard and Shields come from `extension/`. `tools/chromium/pack-extension.mjs` packs it as a
signed CRX3 file. The signing key fixes the extension's ID (`kceipbaiojomdibnboffoieecidpfdck`) and
comes from the `ORBIT_EXTENSION_KEY` secret. Losing the key means a new ID, and people would lose
the extension's saved data on the next update.

`tools/chromium/make-icons.ps1` regenerates `overlay/` logos and `mac-icons/` from `branding/`.
`tools/design/browser-icons.mjs` writes Orbit's toolbar and tab icons into `overlay/` as Chromium
`.icon` files.
The builds run in `.github/workflows/browser-*.yml`.
