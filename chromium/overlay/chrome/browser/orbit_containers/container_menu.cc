// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "chrome/browser/orbit_containers/container_menu.h"

#include <utility>

#include "base/functional/bind.h"
#include "base/i18n/icubridge/default_icu_locale.h"
#include "base/memory/weak_ptr.h"
#include "chrome/app/vector_icons/vector_icons.h"
#include "chrome/browser/orbit_containers/containers.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/navigator/browser_navigator.h"
#include "chrome/browser/ui/navigator/browser_navigator_params.h"
#include "chrome/browser/ui/tabs/tab_enums.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "chrome/common/webui_url_constants.h"
#include "content/public/browser/web_contents.h"
#include "ui/base/accelerators/menu_label_accelerator_util.h"
#include "ui/base/models/image_model.h"
#include "ui/base/page_transition_types.h"
#include "ui/base/ui_base_features.h"
#include "ui/base/window_open_disposition.h"
#include "ui/color/color_id.h"
#include "url/gurl.h"
#include "url/origin.h"

namespace orbit {

namespace {

constexpr int kFirstContainerCommandId = kContainerMenuCommandId + 1;
constexpr int kDotSize = 12;

std::u16string Text(std::u16string english, std::u16string arabic) {
  return base::i18n::GetDefaultIcuLocale().language_subtag() == "ar" ? arabic
                                                                     : english;
}

ui::ImageModel Dot(ui::ColorVariant color) {
  return ui::ImageModel::FromVectorIcon(
      features::IsRoundedIconsEnabled() ? kCircleFilledIcon : kTabGroupOldIcon,
      color, kDotSize);
}

bool CanUseContainers(BrowserWindowInterface* browser) {
  return browser && browser->GetType() == BrowserWindowInterface::TYPE_NORMAL;
}

void OpenNewTab(base::WeakPtr<BrowserWindowInterface> browser,
                const std::string& container) {
  if (!browser) {
    return;
  }
  NavigateParams params(browser.get(), GURL(chrome::kChromeUINewTabURL),
                        ui::PAGE_TRANSITION_AUTO_TOPLEVEL);
  params.disposition = ui::mojom::WindowOpenDisposition::kNewForegroundTab;
  params.orbit_container =
      GetContainerStorage(browser->GetProfile(), container);
  Navigate(&params);
}

void OpenLink(base::WeakPtr<BrowserWindowInterface> browser,
              const GURL& link,
              const url::Origin& initiator,
              const std::string& container) {
  if (!browser) {
    return;
  }
  NavigateParams params(browser.get(), link, ui::PAGE_TRANSITION_LINK);
  params.disposition = ui::mojom::WindowOpenDisposition::kNewBackgroundTab;
  params.initiator_origin = initiator;
  params.orbit_container =
      GetContainerStorage(browser->GetProfile(), container);
  Navigate(&params);
}

void OpenPageAgain(base::WeakPtr<BrowserWindowInterface> browser,
                   base::WeakPtr<content::WebContents> page,
                   const std::string& container) {
  if (!browser || !page) {
    return;
  }
  NavigateParams params(browser.get(), page->GetLastCommittedURL(),
                        ui::PAGE_TRANSITION_AUTO_TOPLEVEL);
  params.disposition = ui::mojom::WindowOpenDisposition::kNewForegroundTab;
  params.orbit_container =
      GetContainerStorage(browser->GetProfile(), container);
  const int index =
      browser->GetTabStripModel()->GetIndexOfWebContents(page.get());
  if (index != TabStripModel::kNoTab) {
    params.tabstrip_index = index + 1;
    params.tabstrip_add_types |= AddTabTypes::ADD_FORCE_INDEX;
  }
  Navigate(&params);
}

}  // namespace

ContainerMenu::ContainerMenu(std::u16string label, Open open)
    : ui::SimpleMenuModel(this),
      label_(std::move(label)),
      open_(std::move(open)) {}

ContainerMenu::~ContainerMenu() = default;

// static
std::unique_ptr<ContainerMenu> ContainerMenu::Create(
    BrowserWindowInterface* browser,
    const std::string& current,
    std::u16string label,
    Open open) {
  std::unique_ptr<ContainerMenu> menu(
      new ContainerMenu(std::move(label), std::move(open)));
  if (!current.empty()) {
    menu->ids_.push_back(std::string());
    menu->AddItem(kFirstContainerCommandId,
                  Text(u"No container", u"\u0628\u062f\u0648\u0646 \u062d\u0627\u0648\u064a\u0629"));
  }
  for (const Container& container : GetContainers(browser->GetProfile())) {
    if (container.id == current) {
      continue;
    }
    menu->AddItemWithIcon(
        kFirstContainerCommandId + static_cast<int>(menu->ids_.size()),
        ui::EscapeMenuLabelAmpersands(container.name),
        Dot(GetColorValue(container.color)));
    menu->ids_.push_back(container.id);
  }
  return menu->ids_.empty() ? nullptr : std::move(menu);
}

// static
std::unique_ptr<ContainerMenu> ContainerMenu::ForNewTab(
    BrowserWindowInterface* browser) {
  if (!CanUseContainers(browser)) {
    return nullptr;
  }
  return Create(browser, std::string(),
                Text(u"New tab in container",
                     u"\u0639\u0644\u0627\u0645\u0629 \u062a\u0628\u0648\u064a\u0628 \u062c\u062f\u064a\u062f\u0629"
                     u" \u0641\u064a \u062d\u0627\u0648\u064a\u0629"),
                base::BindRepeating(&OpenNewTab, browser->GetWeakPtr()));
}

// static
std::unique_ptr<ContainerMenu> ContainerMenu::ForLink(
    BrowserWindowInterface* browser,
    content::WebContents* page,
    const GURL& link,
    const url::Origin& initiator) {
  if (!CanUseContainers(browser) || !link.SchemeIsHTTPOrHTTPS()) {
    return nullptr;
  }
  return Create(
      browser, GetContainerId(page),
      Text(u"Open link in container",
           u"\u0641\u062a\u062d \u0627\u0644\u0631\u0627\u0628\u0637 \u0641\u064a \u062d\u0627\u0648\u064a\u0629"),
      base::BindRepeating(&OpenLink, browser->GetWeakPtr(), link, initiator));
}

// static
std::unique_ptr<ContainerMenu> ContainerMenu::ForTab(
    BrowserWindowInterface* browser,
    content::WebContents* page) {
  if (!CanUseContainers(browser) ||
      !page->GetLastCommittedURL().SchemeIsHTTPOrHTTPS()) {
    return nullptr;
  }
  return Create(browser, GetContainerId(page),
                Text(u"Open in container",
                     u"\u0641\u062a\u062d \u0641\u064a \u062d\u0627\u0648\u064a\u0629"),
                base::BindRepeating(&OpenPageAgain, browser->GetWeakPtr(),
                                    page->GetWeakPtr()));
}

void ContainerMenu::AddTo(ui::SimpleMenuModel& menu) {
  menu.AddSubMenuWithIcon(kContainerMenuCommandId, label_, this,
                          Dot(ui::kColorMenuIcon));
}

void ContainerMenu::ExecuteCommand(int command_id, int event_flags) {
  open_.Run(ids_[command_id - kFirstContainerCommandId]);
}

void OpenContainerTab(BrowserWindowInterface* browser, const std::string& id) {
  if (CanUseContainers(browser)) {
    OpenNewTab(browser->GetWeakPtr(), id);
  }
}

}  // namespace orbit
