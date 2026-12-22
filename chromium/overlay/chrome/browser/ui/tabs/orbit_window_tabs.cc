// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "chrome/browser/ui/tabs/orbit_window_tabs.h"

#include <memory>
#include <utility>
#include <variant>
#include <vector>

#include "base/functional/bind.h"
#include "base/location.h"
#include "base/memory/weak_ptr.h"
#include "base/task/sequenced_task_runner.h"
#include "base/time/time.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/lifetime/browser_shutdown.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface_iterator.h"
#include "chrome/browser/ui/tabs/tab_enums.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "chrome/browser/ui/unload_controller.h"
#include "chrome/browser/ui/views/tabs/dragging/tab_drag_controller.h"
#include "chrome/common/pref_names.h"
#include "components/prefs/pref_service.h"
#include "components/tabs/public/tab_interface.h"

namespace orbit {

namespace {

// Long enough for the click that activated the window to end before tabs move
// under the pointer.
constexpr base::TimeDelta kAfterActivation = base::Milliseconds(300);

bool IsClosing(BrowserWindowInterface* browser) {
  const UnloadController* unload = UnloadController::From(browser);
  return unload->is_attempting_to_close_browser() ||
         unload->force_skip_warning_user_on_close();
}

// The other windows with tabs of the same profile, the last used one first.
std::vector<BrowserWindowInterface*> OtherWindows(
    BrowserWindowInterface* browser) {
  std::vector<BrowserWindowInterface*> windows;
  ForEachCurrentBrowserWindowInterfaceOrderedByActivation(
      [&](BrowserWindowInterface* other) {
        if (other != browser && other->GetProfile() == browser->GetProfile() &&
            other->GetType() == BrowserWindowInterface::Type::TYPE_NORMAL &&
            !other->GetTabStripModel()->empty() && !IsClosing(other)) {
          windows.push_back(other);
        }
        return true;
      });
  return windows;
}

void MoveTabs(BrowserWindowInterface* from,
              BrowserWindowInterface* to,
              const std::vector<int>& indices) {
  if (indices.empty()) {
    return;
  }
  TabStripModel* source = from->GetTabStripModel();
  TabStripModel* target = to->GetTabStripModel();
  tabs::TabInterface* const shown = target->GetActiveTab();

  for (auto& moved : source->DetachTabsAndCollectionsForInsertion(indices)) {
    if (auto* tab = std::get_if<std::unique_ptr<DetachedTab>>(&moved)) {
      const bool pinned = (*tab)->was_pinned_at_time_of_removal;
      target->InsertDetachedTabAt(
          pinned ? target->IndexOfFirstNonPinnedTab() : target->count(),
          std::move((*tab)->tab),
          pinned ? AddTabTypes::ADD_PINNED : AddTabTypes::ADD_NONE);
      continue;
    }
    auto& collection = std::get<std::unique_ptr<DetachedTabCollection>>(moved);
    if (std::holds_alternative<std::unique_ptr<tabs::TabGroupTabCollection>>(
            collection->collection_)) {
      target->InsertDetachedTabGroupAt(std::move(collection), target->count());
    } else {
      const bool pinned = collection->pinned_;
      target->InsertDetachedSplitTabAt(
          std::move(collection),
          pinned ? target->IndexOfFirstNonPinnedTab() : target->count(),
          pinned);
    }
  }

  if (shown && target->GetActiveTab() != shown) {
    target->ActivateTabAt(target->GetIndexOfTab(shown));
  }
}

std::vector<int> PinnedTabs(BrowserWindowInterface* browser,
                            bool with_shown_tabs) {
  TabStripModel* model = browser->GetTabStripModel();
  std::vector<int> indices;
  for (int i = 0; i < model->IndexOfFirstNonPinnedTab(); ++i) {
    if (with_shown_tabs || !model->GetTabAtIndex(i)->IsVisible()) {
      indices.push_back(i);
    }
  }
  return indices;
}

bool PinnedTabsFollow(BrowserWindowInterface* browser) {
  return browser->GetType() == BrowserWindowInterface::Type::TYPE_NORMAL &&
         browser->GetProfile()->GetPrefs()->GetBoolean(
             prefs::kOrbitPinnedTabsFollow);
}

void BringPinnedTabs(base::WeakPtr<BrowserWindowInterface> browser) {
  if (!browser || !browser->IsActive() || IsClosing(browser.get()) ||
      browser->GetTabStripModel()->empty()) {
    return;
  }
  if (TabDragController::IsActive()) {
    BringPinnedTabsSoon(browser.get());
    return;
  }
  for (BrowserWindowInterface* other : OtherWindows(browser.get())) {
    MoveTabs(other, browser.get(),
             PinnedTabs(other, /*with_shown_tabs=*/false));
  }
}

void HandOverPinnedTabs(base::WeakPtr<BrowserWindowInterface> browser) {
  if (!browser) {
    return;
  }
  const std::vector<BrowserWindowInterface*> others =
      OtherWindows(browser.get());
  if (!others.empty()) {
    MoveTabs(browser.get(), others.front(),
             PinnedTabs(browser.get(), /*with_shown_tabs=*/true));
  }
}

}  // namespace

std::u16string BringAllTabsLabel() {
  return g_browser_process->GetApplicationLocale().starts_with("ar")
             ? u"\u0625\u062d\u0636\u0627\u0631 \u0643\u0644 "
               u"\u0639\u0644\u0627\u0645\u0627\u062a "
               u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 "
               u"\u0625\u0644\u0649 \u0647\u0630\u0647 "
               u"\u0627\u0644\u0646\u0627\u0641\u0630\u0629"
             : u"Bring all tabs to this window";
}

void BringAllTabs(BrowserWindowInterface* browser) {
  for (BrowserWindowInterface* other : OtherWindows(browser)) {
    std::vector<int> indices(other->GetTabStripModel()->count());
    for (size_t i = 0; i < indices.size(); ++i) {
      indices[i] = static_cast<int>(i);
    }
    MoveTabs(other, browser, indices);
  }
}

void BringPinnedTabsSoon(BrowserWindowInterface* browser) {
  if (!PinnedTabsFollow(browser)) {
    return;
  }
  base::SequencedTaskRunner::GetCurrentDefault()->PostDelayedTask(
      FROM_HERE, base::BindOnce(&BringPinnedTabs, browser->GetWeakPtr()),
      kAfterActivation);
}

bool KeepPinnedTabs(BrowserWindowInterface* browser) {
  if (!PinnedTabsFollow(browser) || IsClosing(browser) ||
      browser_shutdown::IsTryingToQuit() || OtherWindows(browser).empty()) {
    return false;
  }
  TabStripModel* model = browser->GetTabStripModel();
  if (model->empty() || model->IndexOfFirstNonPinnedTab() < model->count()) {
    HandOverPinnedTabs(browser->GetWeakPtr());
    return false;
  }
  base::SequencedTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE, base::BindOnce(&HandOverPinnedTabs, browser->GetWeakPtr()));
  return true;
}

}  // namespace orbit
