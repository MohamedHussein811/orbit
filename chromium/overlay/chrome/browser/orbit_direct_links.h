// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#ifndef CHROME_BROWSER_ORBIT_DIRECT_LINKS_H_
#define CHROME_BROWSER_ORBIT_DIRECT_LINKS_H_

class GURL;

namespace content {
class NavigationThrottleRegistry;
}

namespace orbit {

// The page a known tracking redirect leads to, or an empty URL when `url` is
// not one.
GURL DirectLinkFor(const GURL& url);

// Opens the destination before the tracker is contacted.
void MaybeAddDirectLinksThrottle(content::NavigationThrottleRegistry& registry);

}  // namespace orbit

#endif  // CHROME_BROWSER_ORBIT_DIRECT_LINKS_H_
