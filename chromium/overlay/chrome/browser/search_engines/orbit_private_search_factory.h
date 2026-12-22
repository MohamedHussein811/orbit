// Copyright 2026 NovaTech
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#ifndef CHROME_BROWSER_SEARCH_ENGINES_ORBIT_PRIVATE_SEARCH_FACTORY_H_
#define CHROME_BROWSER_SEARCH_ENGINES_ORBIT_PRIVATE_SEARCH_FACTORY_H_

#include <memory>

#include "base/no_destructor.h"
#include "chrome/browser/profiles/profile_keyed_service_factory.h"

class Profile;
class TemplateURLService;

namespace orbit {

// Keyword of the search engine private windows use. Empty means the same one
// as other windows.
inline constexpr char kPrivateSearchEnginePref[] =
    "orbit.private_search_engine";

// Gives private windows search engines of their own when the person chose a
// separate engine for them.
class PrivateSearchFactory : public ProfileKeyedServiceFactory {
 public:
  // The search engines of the private window profile |profile|, or null when
  // it shares those of other windows. The answer stays the same for as long as
  // private windows are open.
  static TemplateURLService* GetForProfile(Profile* profile);

  static PrivateSearchFactory* GetInstance();

 private:
  friend base::NoDestructor<PrivateSearchFactory>;

  PrivateSearchFactory();
  ~PrivateSearchFactory() override;

  // BrowserContextKeyedServiceFactory:
  std::unique_ptr<KeyedService> BuildServiceInstanceForBrowserContext(
      content::BrowserContext* context) const override;
  void RegisterProfilePrefs(
      user_prefs::PrefRegistrySyncable* registry) override;
  bool ServiceIsNULLWhileTesting() const override;
};

}  // namespace orbit

#endif  // CHROME_BROWSER_SEARCH_ENGINES_ORBIT_PRIVATE_SEARCH_FACTORY_H_
