// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#ifndef CHROME_BROWSER_ORBIT_UPDATER_H_
#define CHROME_BROWSER_ORBIT_UPDATER_H_

namespace orbit {

// Keeps an Orbit install up to date on Windows and macOS. A few minutes after start and then every
// few hours, it reads Orbit's release feed, checks the feed's Ed25519 signature against the key
// built into Orbit, downloads a newer version, checks its size and SHA-256 against the feed, and
// installs it next to the running copy; the menu then offers to relaunch. What differs per system
// is in orbit_updater_platform.h. Turned off by --disable-background-networking. The About page can
// ask for a check at any time, also when automatic updates are off.
void StartUpdater();
void StopUpdater();

}  // namespace orbit

#endif  // CHROME_BROWSER_ORBIT_UPDATER_H_
