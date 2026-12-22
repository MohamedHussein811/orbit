// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "chrome/browser/orbit_containers/containers.h"

#include <algorithm>
#include <array>
#include <utility>

#include "base/rand_util.h"
#include "base/strings/strcat.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "base/values.h"
#include "components/pref_registry/pref_registry_syncable.h"
#include "components/prefs/pref_service.h"
#include "components/prefs/scoped_user_pref_update.h"
#include "components/user_prefs/user_prefs.h"
#include "content/public/browser/browser_context.h"
#include "content/public/browser/orbit_container_storage.h"
#include "content/public/browser/security_principal.h"
#include "content/public/browser/site_instance.h"
#include "content/public/browser/web_contents.h"
#include "url/gurl.h"
#include "url/url_constants.h"

namespace orbit {

namespace {

constexpr char kId[] = "id";
constexpr char kName[] = "name";
constexpr char kColor[] = "color";

constexpr size_t kMaxContainers = 50;
constexpr size_t kMaxNameLength = 24;
constexpr size_t kMaxIdLength = 32;

struct ColorValue {
  std::string_view name;
  SkColor value;
};

constexpr auto kColors = std::to_array<ColorValue>({
    {"blue", SkColorSetRGB(0x4C, 0x8D, 0xF6)},
    {"teal", SkColorSetRGB(0x2B, 0xB3, 0xA3)},
    {"green", SkColorSetRGB(0x4C, 0xAF, 0x50)},
    {"yellow", SkColorSetRGB(0xE3, 0xB3, 0x41)},
    {"orange", SkColorSetRGB(0xF0, 0x8A, 0x3C)},
    {"red", SkColorSetRGB(0xE5, 0x53, 0x4B)},
    {"pink", SkColorSetRGB(0xE0, 0x6C, 0xB0)},
    {"purple", SkColorSetRGB(0xA3, 0x71, 0xF7)},
});

// The id names a folder on disk.
bool IsValidId(std::string_view id) {
  return !id.empty() && id.size() <= kMaxIdLength &&
         std::ranges::all_of(id, [](char c) {
           return base::IsAsciiLower(c) || base::IsAsciiDigit(c);
         });
}

std::string GetStorageDomain(std::string_view id) {
  return base::StrCat({content::kOrbitContainerPrefix, id});
}

std::string_view CleanColor(std::string_view color) {
  const auto found = std::ranges::find(kColors, color, &ColorValue::name);
  return found == kColors.end() ? kColors[0].name : found->name;
}

std::optional<Container> FindContainer(content::BrowserContext* context,
                                       std::string_view id) {
  for (Container& container : GetContainers(context)) {
    if (container.id == id) {
      return std::move(container);
    }
  }
  return std::nullopt;
}

}  // namespace

void RegisterContainerPrefs(user_prefs::PrefRegistrySyncable* registry) {
  registry->RegisterListPref(kContainersPref);
}

std::vector<Container> GetContainers(content::BrowserContext* context) {
  std::vector<Container> containers;
  if (context->IsOffTheRecord()) {
    return containers;
  }
  for (const base::Value& value :
       user_prefs::UserPrefs::Get(context)->GetList(kContainersPref)) {
    const base::DictValue* dict = value.GetIfDict();
    const std::string* id = dict ? dict->FindString(kId) : nullptr;
    const std::string* name = dict ? dict->FindString(kName) : nullptr;
    const std::string* color = dict ? dict->FindString(kColor) : nullptr;
    if (!id || !name || !IsValidId(*id)) {
      continue;
    }
    containers.push_back({*id, base::UTF8ToUTF16(*name),
                          std::string(CleanColor(color ? *color : ""))});
  }
  return containers;
}

std::optional<content::StoragePartitionConfig> GetContainerStorage(
    content::BrowserContext* context,
    std::string_view id) {
  if (!FindContainer(context, id)) {
    return std::nullopt;
  }
  return content::StoragePartitionConfig::Create(
      context, GetStorageDomain(id), /*partition_name=*/"",
      /*in_memory=*/false);
}

std::string GetContainerId(const content::StoragePartitionConfig& storage) {
  const std::optional<std::string_view> id =
      base::RemovePrefix(storage.partition_domain(),
                         content::kOrbitContainerPrefix);
  return std::string(id.value_or(""));
}

std::string GetContainerId(content::WebContents* web_contents) {
  return web_contents ? GetContainerId(web_contents->GetSiteInstance()
                                           ->GetSecurityPrincipal()
                                           .GetStoragePartitionConfig())
                      : std::string();
}

std::optional<content::StoragePartitionConfig> GetStorageForNewTab(
    content::BrowserContext* context,
    const GURL& url,
    const std::optional<content::StoragePartitionConfig>& asked,
    content::SiteInstance* source) {
  if (context->IsOffTheRecord()) {
    return std::nullopt;
  }
  if (asked) {
    return asked;
  }
  if (!source || source->GetBrowserContext() != context ||
      !(url.is_empty() || url.SchemeIsHTTPOrHTTPS() || url.SchemeIsBlob() ||
        url.SchemeIsFileSystem() || url.SchemeIs(url::kAboutScheme) ||
        url.SchemeIs(url::kDataScheme))) {
    return std::nullopt;
  }
  const content::StoragePartitionConfig& storage =
      source->GetSecurityPrincipal().GetStoragePartitionConfig();
  return content::IsOrbitContainer(storage) ? std::make_optional(storage)
                                            : std::nullopt;
}

std::optional<Container> GetContainer(content::WebContents* web_contents) {
  const std::string id = GetContainerId(web_contents);
  return id.empty() ? std::nullopt
                    : FindContainer(web_contents->GetBrowserContext(), id);
}

SkColor GetColorValue(std::string_view color) {
  const auto found = std::ranges::find(kColors, color, &ColorValue::name);
  return found == kColors.end() ? kColors[0].value : found->value;
}

void SaveContainer(content::BrowserContext* context,
                   std::string_view id,
                   std::u16string_view name,
                   std::string_view color) {
  const std::u16string clean_name(base::TrimWhitespace(
      base::CollapseWhitespace(name, /*trim_sequences_with_line_breaks=*/true)
          .substr(0, kMaxNameLength),
      base::TRIM_ALL));
  if (clean_name.empty() || context->IsOffTheRecord()) {
    return;
  }
  ScopedListPrefUpdate update(user_prefs::UserPrefs::Get(context),
                              kContainersPref);
  for (base::Value& value : *update) {
    base::DictValue* dict = value.GetIfDict();
    const std::string* known = dict ? dict->FindString(kId) : nullptr;
    if (known && *known == id) {
      dict->Set(kName, clean_name);
      dict->Set(kColor, CleanColor(color));
      return;
    }
  }
  if (update->size() >= kMaxContainers) {
    return;
  }
  base::DictValue added;
  added.Set(kId, base::ToLowerASCII(base::HexEncode(
                     base::RandBytesAsVector(kMaxIdLength / 4))));
  added.Set(kName, clean_name);
  added.Set(kColor, CleanColor(color));
  update->Append(std::move(added));
}

void DeleteContainer(content::BrowserContext* context,
                     const std::string& id,
                     base::OnceClosure clean_later,
                     base::OnceClosure done) {
  if (!FindContainer(context, id)) {
    return;
  }
  {
    ScopedListPrefUpdate update(user_prefs::UserPrefs::Get(context),
                                kContainersPref);
    update->EraseIf([&](const base::Value& value) {
      const base::DictValue* dict = value.GetIfDict();
      const std::string* known = dict ? dict->FindString(kId) : nullptr;
      return known && *known == id;
    });
  }
  context->AsyncObliterateStoragePartition(
      GetStorageDomain(id), std::move(clean_later), std::move(done));
}

}  // namespace orbit
