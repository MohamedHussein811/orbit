// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#ifndef CHROME_BROWSER_ORBIT_LINK_ADDRESS_H_
#define CHROME_BROWSER_ORBIT_LINK_ADDRESS_H_

#include <string_view>

class GURL;

namespace orbit {

// Web addresses a link rule applies to.
struct LinkAddress {
  bool Matches(const GURL& url) const;

  // Empty for every host.
  std::string_view host;
  bool subdomains;
  // The path and query, for base::MatchPattern().
  std::string_view path;
};

}  // namespace orbit

#endif  // CHROME_BROWSER_ORBIT_LINK_ADDRESS_H_
