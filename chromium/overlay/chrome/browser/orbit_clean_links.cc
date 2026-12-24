// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "chrome/browser/orbit_clean_links.h"

#include <stddef.h>

#include <algorithm>
#include <array>
#include <bitset>
#include <string>
#include <string_view>
#include <vector>

#include "base/strings/string_split.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "chrome/browser/orbit_clean_links_rules.h"
#include "url/gurl.h"

namespace orbit {

namespace {

// No page needs a longer address.
constexpr size_t kMaxCopiedLength = 8192;

// Click and visitor ids of ad and mail services, on any site. The generated
// table has the rest.
constexpr auto kClickIds = std::to_array<std::string_view>({
    "__hsfp", "_gl", "_openstat", "dclid", "fbclid", "mc_eid", "msclkid",
    "oly_anon_id", "oly_enc_id", "rb_clickid", "twclid", "vero_conv",
    "vero_id", "wickedid",
});

}  // namespace

GURL CleanLink(const GURL& url) {
  if (!url.SchemeIsHTTPOrHTTPS() || !url.has_query()) {
    return GURL();
  }

  std::bitset<kCleanLinkRuleCount> included;
  std::bitset<kCleanLinkRuleCount> excluded;
  for (const CleanLinkPattern& pattern : kCleanLinkPatterns) {
    if (pattern.address.Matches(url)) {
      (pattern.exclude ? excluded : included).set(pattern.rule);
    }
  }
  const auto rules = included & ~excluded;

  std::vector<std::string_view> tracking(kClickIds.begin(), kClickIds.end());
  for (const CleanLinkParameter& parameter : kCleanLinkParameters) {
    if (rules.test(parameter.rule)) {
      tracking.push_back(parameter.name);
    }
  }

  const std::vector<std::string_view> all = base::SplitStringPiece(
      url.query(), "&", base::KEEP_WHITESPACE, base::SPLIT_WANT_ALL);
  std::vector<std::string_view> kept;
  for (std::string_view pair : all) {
    if (!std::ranges::contains(tracking, pair.substr(0, pair.find('=')))) {
      kept.push_back(pair);
    }
  }
  if (kept.size() == all.size()) {
    return GURL();
  }

  const std::string query = base::JoinString(kept, "&");
  GURL::Replacements replacements;
  if (query.empty()) {
    replacements.ClearQuery();
  } else {
    replacements.SetQueryStr(query);
  }
  return url.ReplaceComponents(replacements);
}

std::u16string CleanCopiedText(const std::u16string& text) {
  if (text.size() > kMaxCopiedLength || !text.starts_with(u"http") ||
      text.find_first_of(base::kWhitespaceUTF16) != std::u16string::npos) {
    return text;
  }
  const GURL clean = CleanLink(GURL(text));
  return clean.is_valid() ? base::UTF8ToUTF16(clean.spec()) : text;
}

}  // namespace orbit
