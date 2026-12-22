// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#ifndef CHROME_BROWSER_ORBIT_CONTAINERS_CONTAINER_MENU_H_
#define CHROME_BROWSER_ORBIT_CONTAINERS_CONTAINER_MENU_H_

#include <memory>
#include <string>
#include <vector>

#include "base/functional/callback.h"
#include "ui/menus/simple_menu_model.h"

class BrowserWindowInterface;
class GURL;

namespace content {
class WebContents;
}

namespace url {
class Origin;
}

namespace orbit {

// The row that opens the menu. The rows of the containers follow this number.
inline constexpr int kContainerMenuCommandId = 34198;

// The person's containers, to open something in one of them. There is no menu
// when there is nothing to choose from.
class ContainerMenu : public ui::SimpleMenuModel,
                      public ui::SimpleMenuModel::Delegate {
 public:
  static std::unique_ptr<ContainerMenu> ForNewTab(
      BrowserWindowInterface* browser);
  static std::unique_ptr<ContainerMenu> ForLink(BrowserWindowInterface* browser,
                                                content::WebContents* page,
                                                const GURL& link,
                                                const url::Origin& initiator);
  static std::unique_ptr<ContainerMenu> ForTab(BrowserWindowInterface* browser,
                                               content::WebContents* page);

  ContainerMenu(const ContainerMenu&) = delete;
  ContainerMenu& operator=(const ContainerMenu&) = delete;
  ~ContainerMenu() override;

  void AddTo(ui::SimpleMenuModel& menu);

  // ui::SimpleMenuModel::Delegate:
  void ExecuteCommand(int command_id, int event_flags) override;

 private:
  // Called with the id of the chosen container, empty for a normal tab.
  using Open = base::RepeatingCallback<void(const std::string&)>;

  ContainerMenu(std::u16string label, Open open);

  // `current` is the page's container. It is left out, and a row to open a
  // normal tab comes first.
  static std::unique_ptr<ContainerMenu> Create(BrowserWindowInterface* browser,
                                               const std::string& current,
                                               std::u16string label,
                                               Open open);

  const std::u16string label_;
  const Open open_;
  std::vector<std::string> ids_;
};

// Opens the new tab page in the container `id`.
void OpenContainerTab(BrowserWindowInterface* browser, const std::string& id);

}  // namespace orbit

#endif  // CHROME_BROWSER_ORBIT_CONTAINERS_CONTAINER_MENU_H_
