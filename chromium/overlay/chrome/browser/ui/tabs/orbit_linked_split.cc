// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "chrome/browser/ui/tabs/orbit_linked_split.h"

#include <memory>
#include <optional>
#include <unordered_set>
#include <utility>
#include <vector>

#include "base/functional/bind.h"
#include "base/i18n/rtl.h"
#include "base/location.h"
#include "base/memory/weak_ptr.h"
#include "base/no_destructor.h"
#include "base/task/sequenced_task_runner.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/orbit_containers/containers.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "components/tabs/public/split_tab_data.h"
#include "components/tabs/public/tab_interface.h"
#include "content/public/browser/frame_tree_node_id.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/navigation_handle.h"
#include "content/public/browser/navigation_throttle.h"
#include "content/public/browser/navigation_throttle_registry.h"
#include "content/public/browser/page_navigator.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"
#include "ui/base/window_open_disposition.h"
#include "url/gurl.h"

namespace orbit {

namespace {

using LinkedSplits =
    std::unordered_set<split_tabs::SplitTabId, split_tabs::SplitTabIdHash>;

LinkedSplits& GetLinkedSplits() {
  static base::NoDestructor<LinkedSplits> splits;
  return *splits;
}

// The second view of a linked split view, when `web_contents` is the first.
content::WebContents* SecondViewFor(content::WebContents* web_contents) {
  tabs::TabInterface* tab =
      tabs::TabInterface::MaybeGetFromContents(web_contents);
  if (!tab) {
    return nullptr;
  }
  const std::optional<split_tabs::SplitTabId> split = tab->GetSplit();
  if (!split || !IsSplitLinked(*split)) {
    return nullptr;
  }
  const std::vector<tabs::TabInterface*> views =
      tab->GetBrowserWindowInterface()
          ->GetTabStripModel()
          ->GetSplitData(*split)
          ->ListTabs();
  if (views.size() != 2 || views[0] != tab) {
    return nullptr;
  }
  // A link does not leave its container.
  content::WebContents* second = views[1]->GetContents();
  return GetContainerId(second) == GetContainerId(web_contents) ? second
                                                                : nullptr;
}

// A link that opens its own tab: the page that holds the link, when `handle`
// is the first page of the tab it opened. Tabs opened in the background and
// windows that keep a tie to the page are left alone.
content::WebContents* OpenerPage(content::NavigationHandle& handle) {
  content::WebContents* web_contents = handle.GetWebContents();
  tabs::TabInterface* tab =
      tabs::TabInterface::MaybeGetFromContents(web_contents);
  if (!tab || !tab->IsActivated() ||
      !web_contents->GetController().IsInitialNavigation() ||
      !handle.GetInitiatorFrameToken() ||
      (web_contents->GetOpener() && !handle.WasInitiatedByLinkClick())) {
    return nullptr;
  }
  const content::GlobalRenderFrameHostToken initiator(
      handle.GetInitiatorProcessId(), *handle.GetInitiatorFrameToken());
  content::WebContents* page = content::WebContents::FromRenderFrameHost(
      content::RenderFrameHost::FromFrameToken(initiator));
  return page == web_contents ? nullptr : page;
}

void OpenInSecondView(base::WeakPtr<content::WebContents> second,
                      base::WeakPtr<content::WebContents> new_tab,
                      const content::OpenURLParams& params) {
  if (second) {
    second->OpenURL(params, /*navigation_handle_callback=*/{});
  }
  if (new_tab) {
    new_tab->Close();
  }
}

class LinkedSplitThrottle : public content::NavigationThrottle {
 public:
  // `new_tab` is the tab the link opened for itself, if it did.
  LinkedSplitThrottle(content::NavigationThrottleRegistry& registry,
                      base::WeakPtr<content::WebContents> second,
                      base::WeakPtr<content::WebContents> new_tab)
      : content::NavigationThrottle(registry),
        second_(std::move(second)),
        new_tab_(std::move(new_tab)) {}

  // content::NavigationThrottle:
  ThrottleCheckResult WillStartRequest() override {
    // A page loaded ahead of time belongs to the first view. Its link has to
    // start over to open in the second.
    if (navigation_handle()->IsInPrerenderedMainFrame()) {
      return CANCEL;
    }
    content::OpenURLParams params =
        content::OpenURLParams::FromNavigationHandle(navigation_handle());
    params.disposition = ui::mojom::WindowOpenDisposition::kCurrentTab;
    params.frame_tree_node_id = content::FrameTreeNodeId();
    params.source_site_instance = nullptr;
    base::SequencedTaskRunner::GetCurrentDefault()->PostTask(
        FROM_HERE, base::BindOnce(&OpenInSecondView, second_, new_tab_,
                                  std::move(params)));
    return CANCEL_AND_IGNORE;
  }
  const char* GetNameForLogging() override {
    return "OrbitLinkedSplitThrottle";
  }

 private:
  const base::WeakPtr<content::WebContents> second_;
  const base::WeakPtr<content::WebContents> new_tab_;
};

}  // namespace

bool IsSplitLinked(split_tabs::SplitTabId split) {
  return GetLinkedSplits().contains(split);
}

void SetSplitLinked(split_tabs::SplitTabId split, bool linked) {
  if (linked) {
    GetLinkedSplits().insert(split);
  } else {
    GetLinkedSplits().erase(split);
  }
}

std::u16string LinkSplitLabel(bool side_by_side) {
  if (g_browser_process->GetApplicationLocale().starts_with("ar")) {
    return side_by_side ? u"\u0641\u062a\u062d "
                          u"\u0631\u0648\u0627\u0628\u0637 "
                          u"\u0627\u0644\u0639\u0631\u0636 "
                          u"\u0627\u0644\u0623\u064a\u0645\u0646 "
                          u"\u0641\u064a \u0627\u0644\u0639\u0631\u0636 "
                          u"\u0627\u0644\u0623\u064a\u0633\u0631"
                        : u"\u0641\u062a\u062d "
                          u"\u0631\u0648\u0627\u0628\u0637 "
                          u"\u0627\u0644\u0639\u0631\u0636 "
                          u"\u0627\u0644\u0639\u0644\u0648\u064a "
                          u"\u0641\u064a \u0627\u0644\u0639\u0631\u0636 "
                          u"\u0627\u0644\u0633\u0641\u0644\u064a";
  }
  if (!side_by_side) {
    return u"Open links from the top view in the bottom view";
  }
  return base::i18n::IsRTL()
             ? u"Open links from the right view in the left view"
             : u"Open links from the left view in the right view";
}

void MaybeAddLinkedSplitThrottle(
    content::NavigationThrottleRegistry& registry) {
  if (GetLinkedSplits().empty()) {
    return;
  }
  content::NavigationHandle& handle = registry.GetNavigationHandle();
  if (handle.IsPost() || !handle.GetURL().SchemeIsHTTPOrHTTPS()) {
    return;
  }
  content::WebContents* web_contents = handle.GetWebContents();
  if (handle.IsInPrerenderedMainFrame()) {
    if (SecondViewFor(web_contents)) {
      registry.AddThrottle(std::make_unique<LinkedSplitThrottle>(
          registry, nullptr, nullptr));
    }
    return;
  }
  if (!handle.IsInPrimaryMainFrame() || !handle.IsRendererInitiated() ||
      !handle.HasUserGesture()) {
    return;
  }
  if (handle.WasInitiatedByLinkClick()) {
    if (content::WebContents* second = SecondViewFor(web_contents)) {
      registry.AddThrottle(std::make_unique<LinkedSplitThrottle>(
          registry, second->GetWeakPtr(), nullptr));
      return;
    }
  }
  content::WebContents* page = OpenerPage(handle);
  content::WebContents* second = page ? SecondViewFor(page) : nullptr;
  if (second) {
    registry.AddThrottle(std::make_unique<LinkedSplitThrottle>(
        registry, second->GetWeakPtr(), web_contents->GetWeakPtr()));
  }
}

}  // namespace orbit
