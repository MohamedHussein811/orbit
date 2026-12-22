// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "chrome/browser/orbit_link_address.h"

#include "base/strings/pattern.h"
#include "url/gurl.h"

namespace orbit {

bool LinkAddress::Matches(const GURL& url) const {
  const bool host_matches =
      host.empty() || (subdomains ? url.DomainIs(host) : url.host() == host);
  return host_matches && base::MatchPattern(url.PathForRequestPiece(), path);
}

}  // namespace orbit
