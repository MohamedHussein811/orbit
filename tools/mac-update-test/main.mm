// Runs the Mac updater's install step outside the browser:
//   can-replace <app>
//   replace <disk image> <app> <new version> <running version>
#import <Foundation/Foundation.h>
#include <stdio.h>

#import "chrome/browser/orbit_update_install_mac.h"

int main(int argc, const char* argv[]) {
  @autoreleasepool {
    NSArray<NSString*>* arguments = NSProcessInfo.processInfo.arguments;
    if (argc == 3 && [arguments[1] isEqualToString:@"can-replace"]) {
      const bool can = orbit::CanReplaceApp([NSURL fileURLWithPath:arguments[2]]);
      printf("%s\n", can ? "yes" : "no");
      return can ? 0 : 1;
    }
    if (argc == 6 && [arguments[1] isEqualToString:@"replace"]) {
      NSString* failure = orbit::ReplaceAppFromDiskImage(
          [NSURL fileURLWithPath:arguments[2]], [NSURL fileURLWithPath:arguments[3]],
          arguments[4], arguments[5]);
      printf("%s\n", failure ? failure.UTF8String : "replaced");
      return failure ? 1 : 0;
    }
    fprintf(stderr, "usage: can-replace <app> | replace <image> <app> <new version> <running version>\n");
    return 2;
  }
}
