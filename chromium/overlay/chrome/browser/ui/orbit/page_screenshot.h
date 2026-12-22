// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#ifndef CHROME_BROWSER_UI_ORBIT_PAGE_SCREENSHOT_H_
#define CHROME_BROWSER_UI_ORBIT_PAGE_SCREENSHOT_H_

#include <string>

namespace content {
class WebContents;
}

namespace orbit {

enum class ScreenshotArea {
  // What the tab shows now.
  kVisible,
  // The page from top to bottom.
  kFullPage,
};

// The name of the command in menus and on the toolbar.
std::u16string ScreenshotLabel(ScreenshotArea area);

// Saves a picture of the page as a PNG with the downloads. Does nothing while
// another picture of the same tab is being taken.
void TakeScreenshot(content::WebContents* web_contents, ScreenshotArea area);

}  // namespace orbit

#endif  // CHROME_BROWSER_UI_ORBIT_PAGE_SCREENSHOT_H_
