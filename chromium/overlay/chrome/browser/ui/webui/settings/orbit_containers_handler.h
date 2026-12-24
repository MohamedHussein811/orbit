// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#ifndef CHROME_BROWSER_UI_WEBUI_SETTINGS_ORBIT_CONTAINERS_HANDLER_H_
#define CHROME_BROWSER_UI_WEBUI_SETTINGS_ORBIT_CONTAINERS_HANDLER_H_

#include <stdint.h>

#include <string>
#include <vector>

#include "base/memory/raw_ptr.h"
#include "base/scoped_observation.h"
#include "base/values.h"
#include "chrome/browser/ui/webui/settings/settings_page_ui_handler.h"
#include "content/public/browser/browsing_data_remover.h"

class Profile;

namespace settings {

// Settings > Privacy and security > Containers. The answer to a change is the
// new list.
class OrbitContainersHandler : public SettingsPageUIHandler,
                               public content::BrowsingDataRemover::Observer {
 public:
  explicit OrbitContainersHandler(Profile* profile);
  OrbitContainersHandler(const OrbitContainersHandler&) = delete;
  OrbitContainersHandler& operator=(const OrbitContainersHandler&) = delete;
  ~OrbitContainersHandler() override;

  // SettingsPageUIHandler:
  void RegisterMessages() override;
  void OnJavascriptAllowed() override;
  void OnJavascriptDisallowed() override;

  // content::BrowsingDataRemover::Observer:
  void OnBrowsingDataRemoverDone(uint64_t failed_data_types) override;

 private:
  void HandleGet(const base::ListValue& args);
  void HandleSave(const base::ListValue& args);
  void HandleDelete(const base::ListValue& args);
  void HandleClear(const base::ListValue& args);
  void HandleOpen(const base::ListValue& args);

  void SendContainers(const base::Value& callback_id);

  const raw_ptr<Profile> profile_;

  // Pages waiting for the data of a container to be deleted, oldest first.
  std::vector<std::string> clearing_;

  base::ScopedObservation<content::BrowsingDataRemover,
                          content::BrowsingDataRemover::Observer>
      remover_observation_{this};
};

}  // namespace settings

#endif  // CHROME_BROWSER_UI_WEBUI_SETTINGS_ORBIT_CONTAINERS_HANDLER_H_
