// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#import "chrome/browser/orbit_update_install_mac.h"

#import <Security/Security.h>
#include <errno.h>
#include <stdint.h>
#include <stdio.h>
#include <sys/xattr.h>
#include <unistd.h>

namespace orbit {

namespace {

constexpr int64_t kToolTimeoutSeconds = 10 * 60;

NSString* InfoString(NSURL* app, NSString* key) {
  NSDictionary* info = [NSDictionary
      dictionaryWithContentsOfURL:[app URLByAppendingPathComponent:
                                           @"Contents/Info.plist"]
                            error:nil];
  id value = info[key];
  return [value isKindOfClass:[NSString class]] ? value : nil;
}

NSString* VersionOf(NSURL* app) {
  return InfoString(app, @"CFBundleShortVersionString");
}

NSURL* VersionsFolder(NSURL* app, NSString* name) {
  return [app
      URLByAppendingPathComponent:
          [NSString stringWithFormat:
                        @"Contents/Frameworks/%@ Framework.framework/Versions",
                        name]];
}

NSString* Explain(NSString* step, NSError* error) {
  return [NSString stringWithFormat:@"%@: %@", step, error.description];
}

// Returns the app's code object, or nil.
id StaticCode(NSURL* app) {
  SecStaticCodeRef code = nullptr;
  if (SecStaticCodeCreateWithPath((__bridge CFURLRef)app, kSecCSDefaultFlags,
                                  &code) != errSecSuccess) {
    return nil;
  }
  return CFBridgingRelease(code);
}

OSStatus CheckSignature(NSURL* app, id requirement, SecCSFlags flags) {
  id code = StaticCode(app);
  if (!code) {
    return errSecCSUnsigned;
  }
  return SecStaticCodeCheckValidity((__bridge SecStaticCodeRef)code, flags,
                                    (__bridge SecRequirementRef)requirement);
}

// The rule the installed app's signature sets for other versions of itself.
id DesignatedRequirement(NSURL* app) {
  id code = StaticCode(app);
  SecRequirementRef requirement = nullptr;
  if (!code || SecCodeCopyDesignatedRequirement(
                   (__bridge SecStaticCodeRef)code, kSecCSDefaultFlags,
                   &requirement) != errSecSuccess) {
    return nil;
  }
  return CFBridgingRelease(requirement);
}

bool RunDiskImageTool(NSArray<NSString*>* arguments) {
  NSTask* task = [[NSTask alloc] init];
  task.executableURL = [NSURL fileURLWithPath:@"/usr/bin/hdiutil"];
  task.arguments = arguments;
  task.standardInput = NSFileHandle.fileHandleWithNullDevice;
  task.standardOutput = NSFileHandle.fileHandleWithNullDevice;
  task.standardError = NSFileHandle.fileHandleWithNullDevice;
  dispatch_semaphore_t done = dispatch_semaphore_create(0);
  task.terminationHandler = ^(NSTask*) {
    dispatch_semaphore_signal(done);
  };
  if (![task launchAndReturnError:nil]) {
    return false;
  }
  if (dispatch_semaphore_wait(
          done, dispatch_time(DISPATCH_TIME_NOW,
                              kToolTimeoutSeconds * NSEC_PER_SEC)) != 0) {
    [task terminate];
    return false;
  }
  return task.terminationReason == NSTaskTerminationReasonExit &&
         task.terminationStatus == 0;
}

// Files a browser writes are marked as downloaded, which would make macOS ask before the new app
// opens; its signature is checked here instead. Disk images add Finder information, which strict
// signature checks do not allow in an app.
void RemoveMarks(NSURL* file) {
  removexattr(file.fileSystemRepresentation, "com.apple.quarantine",
              XATTR_NOFOLLOW);
  removexattr(file.fileSystemRepresentation, XATTR_FINDERINFO_NAME,
              XATTR_NOFOLLOW);
}

void RemoveMarksInside(NSURL* root) {
  RemoveMarks(root);
  NSDirectoryEnumerator<NSURL*>* files =
      [NSFileManager.defaultManager enumeratorAtURL:root
                         includingPropertiesForKeys:nil
                                            options:0
                                       errorHandler:nil];
  for (NSURL* file in files) {
    RemoveMarks(file);
  }
}

NSString* CopyFromDiskImage(NSURL* image,
                            NSURL* mount,
                            NSString* app_name,
                            NSURL* copy) {
  NSFileManager* files = NSFileManager.defaultManager;
  NSError* error = nil;
  if (![files createDirectoryAtURL:mount
          withIntermediateDirectories:YES
                           attributes:nil
                                error:&error]) {
    return Explain(@"mount folder", error);
  }
  if (!RunDiskImageTool(@[
        @"attach", image.path, @"-nobrowse", @"-readonly", @"-noautoopen",
        @"-mountpoint", mount.path
      ])) {
    return @"the disk image does not open";
  }
  const BOOL copied =
      [files copyItemAtURL:[mount URLByAppendingPathComponent:app_name]
                     toURL:copy
                     error:&error];
  if (!RunDiskImageTool(@[ @"detach", mount.path ])) {
    RunDiskImageTool(@[ @"detach", mount.path, @"-force" ]);
  }
  return copied ? nil : Explain(@"copy from the disk image", error);
}

NSString* ReplaceThroughFolder(NSURL* staging,
                               NSURL* image,
                               NSURL* app,
                               NSString* version,
                               NSString* running_version) {
  NSString* name = InfoString(app, @"CFBundleExecutable");
  NSString* installed_version = VersionOf(app);
  id requirement = DesignatedRequirement(app);
  if (!name || !installed_version || !requirement) {
    return @"the installed app is not readable";
  }

  NSString* app_name = [name stringByAppendingPathExtension:@"app"];
  NSURL* staged = [staging URLByAppendingPathComponent:app_name];
  NSString* failure = CopyFromDiskImage(
      image, [staging URLByAppendingPathComponent:@"image"], app_name, staged);
  if (failure) {
    return failure;
  }

  if (![VersionOf(staged) isEqualToString:version]) {
    return [NSString stringWithFormat:@"the disk image has version %@, not %@",
                                      VersionOf(staged), version];
  }
  const OSStatus status = CheckSignature(
      staged, requirement,
      kSecCSCheckAllArchitectures | kSecCSCheckNestedCode |
          kSecCSStrictValidate);
  if (status != errSecSuccess) {
    return [NSString
        stringWithFormat:@"the new app's signature does not match (%d)",
                         static_cast<int>(status)];
  }

  NSFileManager* files = NSFileManager.defaultManager;
  NSURL* old_versions = VersionsFolder(app, name);
  NSURL* new_versions = VersionsFolder(staged, name);
  for (NSString* keep in [NSSet
           setWithObjects:running_version, installed_version, nil]) {
    NSURL* from = [old_versions URLByAppendingPathComponent:keep];
    NSURL* to = [new_versions URLByAppendingPathComponent:keep];
    if (![files fileExistsAtPath:from.path] ||
        [files fileExistsAtPath:to.path]) {
      continue;
    }
    NSError* error = nil;
    if (![files copyItemAtURL:from toURL:to error:&error]) {
      return Explain(@"keep the running version", error);
    }
  }
  RemoveMarksInside(staged);

  if (renamex_np(staged.fileSystemRepresentation, app.fileSystemRepresentation,
                 RENAME_SWAP) != 0) {
    return [NSString stringWithFormat:@"swap: error %d", errno];
  }
  [files setAttributes:@{NSFileModificationDate : NSDate.date}
          ofItemAtPath:app.path
                 error:nil];
  return nil;
}

}  // namespace

bool CanReplaceApp(NSURL* app) {
  if (access(app.fileSystemRepresentation, W_OK) != 0 ||
      access(app.URLByDeletingLastPathComponent.fileSystemRepresentation,
             W_OK) != 0) {
    return false;
  }
  SecRequirementRef apple = nullptr;
  if (SecRequirementCreateWithString(CFSTR("anchor apple generic"),
                                     kSecCSDefaultFlags,
                                     &apple) != errSecSuccess) {
    return false;
  }
  return CheckSignature(app, CFBridgingRelease(apple),
                        kSecCSBasicValidateOnly) == errSecSuccess;
}

NSString* ReplaceAppFromDiskImage(NSURL* image,
                                  NSURL* app,
                                  NSString* version,
                                  NSString* running_version) {
  @autoreleasepool {
    NSFileManager* files = NSFileManager.defaultManager;
    NSError* error = nil;
    NSURL* staging = [files URLForDirectory:NSItemReplacementDirectory
                                   inDomain:NSUserDomainMask
                          appropriateForURL:app
                                     create:YES
                                      error:&error];
    if (!staging) {
      return Explain(@"temporary folder", error);
    }
    NSString* failure =
        ReplaceThroughFolder(staging, image, app, version, running_version);
    [files removeItemAtURL:staging error:nil];
    return failure;
  }
}

}  // namespace orbit
