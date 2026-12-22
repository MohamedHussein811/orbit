// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#ifndef CHROME_BROWSER_ORBIT_CLEAN_LINKS_H_
#define CHROME_BROWSER_ORBIT_CLEAN_LINKS_H_

#include <string>

class GURL;

namespace orbit {

// `url` without its known tracking parameters, or an empty URL when it has
// none.
GURL CleanLink(const GURL& url);

// Text a page puts on the clipboard. When it is one web address, its known
// tracking parameters are taken out.
std::u16string CleanCopiedText(const std::u16string& text);

}  // namespace orbit

#endif  // CHROME_BROWSER_ORBIT_CLEAN_LINKS_H_
