// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "chrome/browser/ui/webui/settings/orbit_containers_handler.h"

#include <memory>
#include <optional>
#include <utility>

#include "base/functional/bind.h"
#include "base/functional/callback_helpers.h"
#include "base/memory/weak_ptr.h"
#include "base/strings/utf_string_conversions.h"
#include "base/time/time.h"
#include "chrome/browser/orbit_containers/container_menu.h"
#include "chrome/browser/orbit_containers/containers.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface_iterator.h"
#include "chrome/browser/ui/browser_window/public/global_browser_collection.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "chrome/common/pref_names.h"
#include "components/prefs/pref_service.h"
#include "content/public/browser/browser_context.h"
#include "content/public/browser/browsing_data_filter_builder.h"
#include "content/public/browser/storage_partition_config.h"
#include "content/public/browser/web_ui.h"

namespace settings {

namespace {

void CloseTabs(Profile* profile, const std::string& id) {
  ForEachCurrentBrowserWindowInterfaceOrderedByActivation(
      [&](BrowserWindowInterface* browser) {
        TabStripModel* tabs = browser->GetTabStripModel();
        for (int i = tabs->count() - 1;
             browser->GetProfile() == profile && i >= 0; --i) {
          if (orbit::GetContainerId(tabs->GetWebContentsAt(i)) == id) {
            tabs->DetachAndDeleteWebContentsAt(i);
          }
        }
        return true;
      });
}

// Files still in use are deleted when the browser starts again.
void CleanAtNextStart(base::WeakPtr<content::BrowserContext> context) {
  if (context) {
    Profile::FromBrowserContext(context.get())
        ->GetPrefs()
        ->SetBoolean(prefs::kShouldGarbageCollectStoragePartitions, true);
  }
}

}  // namespace

OrbitContainersHandler::OrbitContainersHandler(Profile* profile)
    : profile_(profile) {}

OrbitContainersHandler::~OrbitContainersHandler() = default;

void OrbitContainersHandler::RegisterMessages() {
  web_ui()->RegisterMessageCallback(
      "orbitGetContainers",
      base::BindRepeating(&OrbitContainersHandler::HandleGet,
                          base::Unretained(this)));
  web_ui()->RegisterMessageCallback(
      "orbitSaveContainer",
      base::BindRepeating(&OrbitContainersHandler::HandleSave,
                          base::Unretained(this)));
  web_ui()->RegisterMessageCallback(
      "orbitDeleteContainer",
      base::BindRepeating(&OrbitContainersHandler::HandleDelete,
                          base::Unretained(this)));
  web_ui()->RegisterMessageCallback(
      "orbitClearContainer",
      base::BindRepeating(&OrbitContainersHandler::HandleClear,
                          base::Unretained(this)));
  web_ui()->RegisterMessageCallback(
      "orbitOpenContainer",
      base::BindRepeating(&OrbitContainersHandler::HandleOpen,
                          base::Unretained(this)));
}

void OrbitContainersHandler::OnJavascriptAllowed() {
  remover_observation_.Observe(profile_->GetBrowsingDataRemover());
}

void OrbitContainersHandler::OnJavascriptDisallowed() {
  remover_observation_.Reset();
  clearing_.clear();
}

void OrbitContainersHandler::OnBrowsingDataRemoverDone(
    uint64_t failed_data_types) {
  if (clearing_.empty()) {
    return;
  }
  const base::Value callback_id(std::move(clearing_.front()));
  clearing_.erase(clearing_.begin());
  ResolveJavascriptCallback(callback_id,
                            base::Value(failed_data_types == 0));
}

void OrbitContainersHandler::HandleGet(const base::ListValue& args) {
  AllowJavascript();
  SendContainers(args[0]);
}

void OrbitContainersHandler::HandleSave(const base::ListValue& args) {
  AllowJavascript();
  orbit::SaveContainer(profile_, args[1].GetString(),
                       base::UTF8ToUTF16(args[2].GetString()),
                       args[3].GetString());
  SendContainers(args[0]);
}

void OrbitContainersHandler::HandleDelete(const base::ListValue& args) {
  AllowJavascript();
  const std::string& id = args[1].GetString();
  if (!id.empty()) {
    CloseTabs(profile_, id);
    orbit::DeleteContainer(
        profile_, id,
        base::BindOnce(&CleanAtNextStart, profile_->GetWeakPtr()),
        base::DoNothing());
  }
  SendContainers(args[0]);
}

void OrbitContainersHandler::HandleClear(const base::ListValue& args) {
  AllowJavascript();
  const std::optional<content::StoragePartitionConfig> storage =
      orbit::GetContainerStorage(profile_, args[1].GetString());
  if (!storage) {
    ResolveJavascriptCallback(args[0], base::Value(false));
    return;
  }
  clearing_.push_back(args[0].GetString());
  auto filter = content::BrowsingDataFilterBuilder::Create(
      content::BrowsingDataFilterBuilder::Mode::kPreserve);
  filter->SetStoragePartitionConfig(*storage);
  profile_->GetBrowsingDataRemover()->RemoveWithFilterAndReply(
      base::Time(), base::Time::Max(),
      content::BrowsingDataRemover::DATA_TYPE_ON_STORAGE_PARTITION,
      content::BrowsingDataRemover::ORIGIN_TYPE_UNPROTECTED_WEB |
          content::BrowsingDataRemover::ORIGIN_TYPE_PROTECTED_WEB,
      std::move(filter), this);
}

void OrbitContainersHandler::HandleOpen(const base::ListValue& args) {
  AllowJavascript();
  orbit::OpenContainerTab(
      GlobalBrowserCollection::GetInstance()->FindBrowserWithTab(
          web_ui()->GetWebContents()),
      args[0].GetString());
}

void OrbitContainersHandler::SendContainers(const base::Value& callback_id) {
  base::ListValue list;
  for (const orbit::Container& container : orbit::GetContainers(profile_)) {
    list.Append(base::DictValue()
                    .Set("id", container.id)
                    .Set("name", container.name)
                    .Set("color", container.color));
  }
  ResolveJavascriptCallback(callback_id, list);
}

}  // namespace settings
