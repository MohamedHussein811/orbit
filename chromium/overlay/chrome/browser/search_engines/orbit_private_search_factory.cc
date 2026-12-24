// Copyright 2026 NovaTech
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "chrome/browser/search_engines/orbit_private_search_factory.h"

#include <string>

#include "base/check_deref.h"
#include "base/functional/bind.h"
#include "base/memory/raw_ptr.h"
#include "base/scoped_observation.h"
#include "base/strings/utf_string_conversions.h"
#include "chrome/browser/metrics/profile_metrics_service_factory.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/profiles/profile_selections.h"
#include "chrome/browser/regional_capabilities/regional_capabilities_service_factory.h"
#include "chrome/browser/search_engine_choice/search_engine_choice_service_factory.h"
#include "chrome/browser/search_engines/chrome_template_url_service_client.h"
#include "chrome/browser/search_engines/template_url_prepopulate_data_resolver_factory.h"
#include "chrome/browser/search_engines/template_url_service_factory.h"
#include "chrome/browser/search_engines/ui_thread_search_terms_data.h"
#include "chrome/browser/webdata_services/web_data_service_factory.h"
#include "components/keyed_service/core/keyed_service.h"
#include "components/keyed_service/core/service_access_type.h"
#include "components/pref_registry/pref_registry_syncable.h"
#include "components/prefs/pref_member.h"
#include "components/prefs/pref_service.h"
#include "components/search_engines/template_url.h"
#include "components/search_engines/template_url_service.h"
#include "components/search_engines/template_url_service_observer.h"

namespace orbit {
namespace {

// The search engines of one private session: those of other windows, with a
// default of their own. The default lives in the private profile's in-memory
// preferences and nothing is saved to the list other windows use.
class PrivateSearch : public KeyedService, public TemplateURLServiceObserver {
 public:
  PrivateSearch(Profile* private_profile,
                Profile* profile,
                TemplateURLService* normal)
      : normal_(normal),
        engines_(std::make_unique<TemplateURLService>(
            CHECK_DEREF(private_profile->GetPrefs()),
            CHECK_DEREF(
                search_engines::SearchEngineChoiceServiceFactory::GetForProfile(
                    profile)),
            CHECK_DEREF(
                TemplateURLPrepopulateData::ResolverFactory::GetForProfile(
                    profile)),
            CHECK_DEREF(regional_capabilities::
                            RegionalCapabilitiesServiceFactory::GetForProfile(
                                profile)),
            CHECK_DEREF(ProfileMetricsServiceFactory::GetForProfile(profile)),
            std::make_unique<UIThreadSearchTermsData>(),
            WebDataServiceFactory::GetKeywordWebDataForProfile(
                profile, ServiceAccessType::EXPLICIT_ACCESS),
            std::make_unique<ChromeTemplateURLServiceClient>(
                /*history_service=*/nullptr),
            /*dsp_change_callback=*/base::RepeatingClosure())) {
    engines_->set_never_save();
    keyword_.Init(kPrivateSearchEnginePref, profile->GetPrefs(),
                  base::BindRepeating(&PrivateSearch::UpdateDefault,
                                      base::Unretained(this)));
    observation_.Observe(normal);
    normal->Load();
    engines_->Load();
    UpdateDefault();
  }
  PrivateSearch(const PrivateSearch&) = delete;
  PrivateSearch& operator=(const PrivateSearch&) = delete;
  ~PrivateSearch() override = default;

  TemplateURLService* engines() { return engines_.get(); }

  // KeyedService:
  void Shutdown() override {
    observation_.Reset();
    keyword_.Destroy();
    normal_ = nullptr;
    engines_->Shutdown();
  }

  // TemplateURLServiceObserver:
  void OnTemplateURLServiceChanged() override { UpdateDefault(); }
  void OnTemplateURLServiceShuttingDown() override {
    observation_.Reset();
    normal_ = nullptr;
  }

 private:
  // Uses the chosen engine, or the one of other windows when none is chosen or
  // the chosen one was removed.
  void UpdateDefault() {
    if (!normal_ || !normal_->loaded() ||
        engines_->is_default_search_managed()) {
      return;
    }
    const std::string keyword = keyword_.GetValue();
    const TemplateURL* wanted =
        keyword.empty()
            ? nullptr
            : normal_->GetTemplateURLForKeyword(base::UTF8ToUTF16(keyword));
    if (!wanted || !wanted->SupportsReplacement(normal_->search_terms_data())) {
      wanted = normal_->GetDefaultSearchProvider();
    }
    if (!wanted) {
      return;
    }
    const TemplateURL* current = engines_->GetDefaultSearchProvider();
    if (current && current->sync_guid() == wanted->sync_guid() &&
        current->url() == wanted->url()) {
      return;
    }
    TemplateURL engine(wanted->data());
    engines_->SetUserSelectedDefaultSearchProvider(&engine);
  }

  raw_ptr<TemplateURLService> normal_;
  std::unique_ptr<TemplateURLService> engines_;
  StringPrefMember keyword_;
  base::ScopedObservation<TemplateURLService, TemplateURLServiceObserver>
      observation_{this};
};

}  // namespace

// static
TemplateURLService* PrivateSearchFactory::GetForProfile(Profile* profile) {
  if (!profile || !profile->IsIncognitoProfile()) {
    return nullptr;
  }
  auto* search = static_cast<PrivateSearch*>(
      GetInstance()->GetServiceForBrowserContext(profile, /*create=*/true));
  return search ? search->engines() : nullptr;
}

// static
PrivateSearchFactory* PrivateSearchFactory::GetInstance() {
  static base::NoDestructor<PrivateSearchFactory> instance;
  return instance.get();
}

PrivateSearchFactory::PrivateSearchFactory()
    : ProfileKeyedServiceFactory(
          "OrbitPrivateSearch",
          ProfileSelections::Builder()
              .WithRegular(ProfileSelection::kOffTheRecordOnly)
              .WithGuest(ProfileSelection::kNone)
              .WithSystem(ProfileSelection::kNone)
              .Build()) {
  DependsOn(
      regional_capabilities::RegionalCapabilitiesServiceFactory::GetInstance());
  DependsOn(ProfileMetricsServiceFactory::GetInstance());
  DependsOn(search_engines::SearchEngineChoiceServiceFactory::GetInstance());
  DependsOn(TemplateURLPrepopulateData::ResolverFactory::GetInstance());
  DependsOn(WebDataServiceFactory::GetInstance());
}

PrivateSearchFactory::~PrivateSearchFactory() = default;

std::unique_ptr<KeyedService>
PrivateSearchFactory::BuildServiceInstanceForBrowserContext(
    content::BrowserContext* context) const {
  Profile* private_profile = Profile::FromBrowserContext(context);
  Profile* profile = private_profile->GetOriginalProfile();
  if (profile->GetPrefs()->GetString(kPrivateSearchEnginePref).empty()) {
    return nullptr;
  }
  TemplateURLService* normal =
      TemplateURLServiceFactory::GetForProfile(profile);
  if (!normal) {
    return nullptr;
  }
  return std::make_unique<PrivateSearch>(private_profile, profile, normal);
}

void PrivateSearchFactory::RegisterProfilePrefs(
    user_prefs::PrefRegistrySyncable* registry) {
  registry->RegisterStringPref(kPrivateSearchEnginePref, std::string());
}

bool PrivateSearchFactory::ServiceIsNULLWhileTesting() const {
  return true;
}

}  // namespace orbit
