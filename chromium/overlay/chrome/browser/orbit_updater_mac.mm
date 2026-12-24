// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#import <Foundation/Foundation.h>

#include "base/apple/bundle_locations.h"
#include "base/apple/foundation_util.h"
#include "base/files/file_path.h"
#include "base/files/file_util.h"
#include "base/logging.h"
#include "base/strings/sys_string_conversions.h"
#include "base/version.h"
#import "chrome/browser/orbit_update_install_mac.h"
#include "chrome/browser/orbit_updater_platform.h"
#include "components/version_info/version_info.h"

namespace orbit::updater_platform {

const char kFeedEntry[] = "mac";

bool UpdatesThisCopy() {
  return base::apple::AmIBundled();
}

LocalState ReadLocalState() {
  @autoreleasepool {
    NSNumber* automatic =
        base::apple::ObjCCast<NSNumber>([NSUserDefaults.standardUserDefaults
            objectForKey:@"OrbitAutomaticUpdates"]);
    return {.can_install = CanReplaceApp(base::apple::OuterBundleURL()),
            .automatic = !automatic || automatic.boolValue};
  }
}

bool Install(const base::FilePath& download, const base::Version& version) {
  @autoreleasepool {
    const base::FilePath image = download.ReplaceExtension(".dmg");
    if (!base::Move(download, image)) {
      base::DeleteFile(download);
      return false;
    }
    NSString* failure = ReplaceAppFromDiskImage(
        base::apple::FilePathToNSURL(image), base::apple::OuterBundleURL(),
        base::SysUTF8ToNSString(version.GetString()),
        base::SysUTF8ToNSString(version_info::GetVersionNumber()));
    base::DeleteFile(image);
    if (failure) {
      LOG(ERROR) << "Orbit update: " << base::SysNSStringToUTF8(failure);
      return false;
    }
    return true;
  }
}

}  // namespace orbit::updater_platform
