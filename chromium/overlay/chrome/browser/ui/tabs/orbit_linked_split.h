// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#ifndef CHROME_BROWSER_UI_TABS_ORBIT_LINKED_SPLIT_H_
#define CHROME_BROWSER_UI_TABS_ORBIT_LINKED_SPLIT_H_

#include <string>

#include "components/split_tabs/split_tab_id.h"

namespace content {
class NavigationThrottleRegistry;
}

// Linked split view: a link clicked in the first view opens in the second, so a
// list stays in place while its pages are read. The choice belongs to one split
// view and lasts as long as that split view does.
namespace orbit {

bool IsSplitLinked(split_tabs::SplitTabId split);
void SetSplitLinked(split_tabs::SplitTabId split, bool linked);

// The split view menu's text, for views side by side or one above the other.
std::u16string LinkSplitLabel(bool side_by_side);

void MaybeAddLinkedSplitThrottle(content::NavigationThrottleRegistry& registry);

}  // namespace orbit

#endif  // CHROME_BROWSER_UI_TABS_ORBIT_LINKED_SPLIT_H_
