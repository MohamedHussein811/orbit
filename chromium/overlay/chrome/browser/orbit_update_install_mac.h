// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#ifndef CHROME_BROWSER_ORBIT_UPDATE_INSTALL_MAC_H_
#define CHROME_BROWSER_ORBIT_UPDATE_INSTALL_MAC_H_

#import <Foundation/Foundation.h>

// The install step of Orbit's Mac updater. It uses only system frameworks, so
// tools/mac-update-test builds and runs this same file without the browser.
namespace orbit {

// Whether this user can replace |app|: it carries a signature from an Apple developer
// certificate, and both the app and the folder it is in are writable. May block.
bool CanReplaceApp(NSURL* app);

// Replaces |app| with the app in the disk image at |image|, in one step: the new app is prepared
// in a temporary folder on the same volume and then swapped with the installed one, so |app| is
// always either the old or the new version. The new app must have the version |version| and
// satisfy the installed app's own signing requirement (same developer, same identifier).
// The versions at |running_version| and on disk stay inside the new app, because running copies
// start their tabs from there. Returns nil when done, or what went wrong. Blocks for a while.
NSString* ReplaceAppFromDiskImage(NSURL* image,
                                  NSURL* app,
                                  NSString* version,
                                  NSString* running_version);

}  // namespace orbit

#endif  // CHROME_BROWSER_ORBIT_UPDATE_INSTALL_MAC_H_
