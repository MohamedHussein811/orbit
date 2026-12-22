// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "chrome/browser/orbit_direct_links.h"

#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <utility>

#include "base/base64url.h"
#include "base/functional/bind.h"
#include "base/location.h"
#include "base/memory/weak_ptr.h"
#include "base/strings/escape.h"
#include "base/strings/pattern.h"
#include "base/strings/strcat.h"
#include "base/strings/string_util.h"
#include "base/task/sequenced_task_runner.h"
#include "chrome/browser/orbit_direct_links_rules.h"
#include "chrome/browser/preloading/prefetch/no_state_prefetch/chrome_no_state_prefetch_contents_delegate.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/common/pref_names.h"
#include "components/prefs/pref_service.h"
#include "content/public/browser/navigation_handle.h"
#include "content/public/browser/navigation_throttle.h"
#include "content/public/browser/navigation_throttle_registry.h"
#include "content/public/browser/page_navigator.h"
#include "content/public/browser/reload_type.h"
#include "content/public/browser/web_contents.h"
#include "content/public/common/referrer.h"
#include "net/base/registry_controlled_domains/registry_controlled_domain.h"
#include "net/base/url_util.h"
#include "ui/base/page_transition_types.h"
#include "url/gurl.h"

namespace orbit {

namespace {

// Trackers can lead to other trackers.
constexpr int kMaxHops = 8;

bool Matches(const DirectLinkPattern& pattern, const GURL& url) {
  const bool host_matches = pattern.subdomains ? url.DomainIs(pattern.host)
                                               : url.host() == pattern.host;
  return host_matches &&
         base::MatchPattern(url.PathForRequestPiece(), pattern.path);
}

std::optional<std::string> FindDestination(const DirectLinkRule& rule,
                                           const GURL& url) {
  std::string value;
  if (rule.source == DirectLinkSource::kParameter) {
    if (!net::GetValueForKeyInQuery(url, rule.parameter, &value)) {
      return std::nullopt;
    }
  } else {
    const std::string_view path = url.path();
    const size_t start = path.find('/', 1);
    if (start == std::string_view::npos) {
      return std::nullopt;
    }
    std::string_view part = path.substr(start + 1);
    if (rule.source == DirectLinkSource::kSecondSegment) {
      part = part.substr(0, part.find('/'));
    }
    value = base::UnescapeBinaryURLComponent(part);
  }
  if (!rule.base64) {
    return value;
  }
  // Accepts both base64 alphabets. A "+" arrives as a space.
  base::ReplaceChars(value, "+ ", "-", &value);
  base::ReplaceChars(value, "/", "_", &value);
  std::string decoded;
  if (!base::Base64UrlDecode(
          value, base::Base64UrlDecodePolicy::IGNORE_PADDING, &decoded)) {
    return std::nullopt;
  }
  return decoded;
}

// One step from a tracker towards the page, or an empty URL.
GURL NextHop(const GURL& url) {
  for (const DirectLinkPattern& pattern : kDirectLinkPatterns) {
    if (!Matches(pattern, url)) {
      continue;
    }
    const DirectLinkRule& rule = kDirectLinkRules[pattern.rule];
    const std::optional<std::string> value = FindDestination(rule, url);
    if (!value || value->empty()) {
      continue;
    }
    GURL next(*value);
    if (!next.is_valid() && !rule.scheme.empty()) {
      next = GURL(base::StrCat({rule.scheme, "://", *value}));
    }
    if (next.is_valid() && next.SchemeIsHTTPOrHTTPS() &&
        !net::registry_controlled_domains::SameDomainOrHost(
            url, next,
            net::registry_controlled_domains::INCLUDE_PRIVATE_REGISTRIES)) {
      return next;
    }
  }
  return GURL();
}

class DirectLinksThrottle : public content::NavigationThrottle {
 public:
  explicit DirectLinksThrottle(content::NavigationThrottleRegistry& registry)
      : content::NavigationThrottle(registry) {}

  // content::NavigationThrottle:
  ThrottleCheckResult WillStartRequest() override { return Check(); }
  ThrottleCheckResult WillRedirectRequest() override { return Check(); }
  const char* GetNameForLogging() override {
    return "OrbitDirectLinksThrottle";
  }

 private:
  ThrottleCheckResult Check() {
    content::NavigationHandle* handle = navigation_handle();
    if (handle->IsPost()) {
      return PROCEED;
    }
    const GURL destination = DirectLinkFor(handle->GetURL());
    if (!destination.is_valid()) {
      return PROCEED;
    }
    // A page loaded ahead of time is dropped. Opening its link comes back here.
    if (handle->IsInPrimaryMainFrame()) {
      content::OpenURLParams params =
          content::OpenURLParams::FromNavigationHandle(handle);
      params.url = destination;
      params.referrer = content::Referrer();
      params.redirect_chain.clear();
      base::SequencedTaskRunner::GetCurrentDefault()->PostTask(
          FROM_HERE,
          base::BindOnce(
              [](base::WeakPtr<content::WebContents> web_contents,
                 const content::OpenURLParams& params) {
                if (web_contents) {
                  web_contents->OpenURL(params,
                                        /*navigation_handle_callback=*/{});
                }
              },
              handle->GetWebContents()->GetWeakPtr(), std::move(params)));
    }
    return CANCEL_AND_IGNORE;
  }
};

}  // namespace

GURL DirectLinkFor(const GURL& url) {
  GURL result;
  GURL current = url;
  for (int hop = 0; hop < kMaxHops && current.SchemeIsHTTPOrHTTPS(); ++hop) {
    current = NextHop(current);
    if (!current.is_valid()) {
      break;
    }
    result = current;
  }
  return result;
}

void MaybeAddDirectLinksThrottle(
    content::NavigationThrottleRegistry& registry) {
  content::NavigationHandle& handle = registry.GetNavigationHandle();
  if (!handle.IsInPrimaryMainFrame() && !handle.IsInPrerenderedMainFrame()) {
    return;
  }
  // Reload and Back open exactly the address they are for.
  if (handle.GetReloadType() != content::ReloadType::NONE ||
      (handle.GetPageTransition() & ui::PAGE_TRANSITION_FORWARD_BACK)) {
    return;
  }
  content::WebContents* web_contents = handle.GetWebContents();
  if (prerender::ChromeNoStatePrefetchContentsDelegate::FromWebContents(
          web_contents)) {
    return;
  }
  const Profile* profile =
      Profile::FromBrowserContext(web_contents->GetBrowserContext());
  if (!profile->GetPrefs()->GetBoolean(prefs::kOrbitDirectLinks)) {
    return;
  }
  registry.AddThrottle(std::make_unique<DirectLinksThrottle>(registry));
}

}  // namespace orbit
