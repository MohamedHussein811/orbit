// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#ifndef CHROME_BROWSER_UI_TABS_ORBIT_WINDOW_TABS_H_
#define CHROME_BROWSER_UI_TABS_ORBIT_WINDOW_TABS_H_

#include <string>

class BrowserWindowInterface;

// Moves tabs between the open windows of one profile. Groups, split views and
// pinned tabs stay what they are, and the window that gets the tabs keeps
// showing the tab it shows.
namespace orbit {

// The tab menu's command and its text.
inline constexpr int kBringAllTabsCommandId = 900;
std::u16string BringAllTabsLabel();

// Moves every tab of the other windows to `browser`. Those windows close.
void BringAllTabs(BrowserWindowInterface* browser);

// Settings > Appearance > Pinned tabs follow you between windows: moves the
// pinned tabs of the other windows to `browser`, shortly after it became the
// window in use. A tab that a window is showing stays there.
void BringPinnedTabsSoon(BrowserWindowInterface* browser);

// The same setting, before `browser` closes: hands its pinned tabs to another
// window. Returns true when these were all its tabs. The window then closes on
// its own once they have moved.
bool KeepPinnedTabs(BrowserWindowInterface* browser);

}  // namespace orbit

#endif  // CHROME_BROWSER_UI_TABS_ORBIT_WINDOW_TABS_H_
