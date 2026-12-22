// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#ifndef CHROME_BROWSER_ORBIT_CONTAINERS_CONTAINERS_H_
#define CHROME_BROWSER_ORBIT_CONTAINERS_CONTAINERS_H_

#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "base/functional/callback_forward.h"
#include "content/public/browser/storage_partition_config.h"
#include "third_party/skia/include/core/SkColor.h"

class GURL;

namespace content {
class BrowserContext;
class SiteInstance;
class WebContents;
}  // namespace content

namespace user_prefs {
class PrefRegistrySyncable;
}

// Containers: tabs with their own cookies and site data. A tab belongs to a
// container from its first page until it closes, and so do the tabs its links
// open. History, bookmarks, passwords and site permissions are shared.
namespace orbit {

// The list of containers, in the profile.
inline constexpr char kContainersPref[] = "orbit.containers";

// Orbit's built-in extension, which saves workspaces.
inline constexpr char kExtensionId[] = "kceipbaiojomdibnboffoieecidpfdck";

// The name under which saved and closed tabs keep the id of their container.
inline constexpr char kContainerTabData[] = "orbit_container";

struct Container {
  std::string id;
  std::u16string name;
  std::string color;
};

void RegisterContainerPrefs(user_prefs::PrefRegistrySyncable* registry);

// Private windows have no containers.
std::vector<Container> GetContainers(content::BrowserContext* context);

// Empty when there is no such container.
std::optional<content::StoragePartitionConfig> GetContainerStorage(
    content::BrowserContext* context,
    std::string_view id);

// Empty when the page is not in a container.
std::string GetContainerId(const content::StoragePartitionConfig& storage);
std::string GetContainerId(content::WebContents* web_contents);

// The storage of a new tab for `url`: the container asked for, or that of the
// page the tab was opened from. Pages of the browser itself do not follow.
// Empty for a normal tab.
std::optional<content::StoragePartitionConfig> GetStorageForNewTab(
    content::BrowserContext* context,
    const GURL& url,
    const std::optional<content::StoragePartitionConfig>& asked,
    content::SiteInstance* source);

// The container of a page, for its tab and the address bar.
std::optional<Container> GetContainer(content::WebContents* web_contents);
SkColor GetColorValue(std::string_view color);

// For Settings. Saving with an empty or unknown id adds a container. Does
// nothing when there are too many or the name is empty.
void SaveContainer(content::BrowserContext* context,
                   std::string_view id,
                   std::u16string_view name,
                   std::string_view color);

// Forgets the container and deletes its data. Its tabs have to be closed
// first. `clean_later` runs when some of it has to wait for the next start.
void DeleteContainer(content::BrowserContext* context,
                     const std::string& id,
                     base::OnceClosure clean_later,
                     base::OnceClosure done);

}  // namespace orbit

#endif  // CHROME_BROWSER_ORBIT_CONTAINERS_CONTAINERS_H_
