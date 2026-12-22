// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#ifndef CHROME_BROWSER_ORBIT_UPDATER_PLATFORM_H_
#define CHROME_BROWSER_ORBIT_UPDATER_PLATFORM_H_

namespace base {
class FilePath;
class Version;
}  // namespace base

// The parts of Orbit's updater that each system does its own way.
namespace orbit::updater_platform {

struct LocalState {
  // Whether this copy can be replaced by this user.
  bool can_install = false;
  // Whether the person lets Orbit update without being asked.
  bool automatic = false;
};

// The feed's entry for this system.
extern const char kFeedEntry[];

// Whether this kind of install updates itself at all.
bool UpdatesThisCopy();

// May block.
LocalState ReadLocalState();

// Installs the checked |download| and removes it. May block for minutes.
bool Install(const base::FilePath& download, const base::Version& version);

}  // namespace orbit::updater_platform

#endif  // CHROME_BROWSER_ORBIT_UPDATER_PLATFORM_H_
