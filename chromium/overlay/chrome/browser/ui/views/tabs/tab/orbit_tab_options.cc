// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "chrome/browser/ui/views/tabs/tab/orbit_tab_options.h"

#include "base/functional/callback.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/common/pref_names.h"
#include "components/prefs/pref_service.h"

OrbitTabOptions::OrbitTabOptions() = default;
OrbitTabOptions::~OrbitTabOptions() = default;

void OrbitTabOptions::Init(BrowserWindowInterface* browser,
                           base::RepeatingClosure changed) {
  if (!browser) {
    return;
  }
  registrar_.Init(browser->GetProfile()->GetPrefs());
  registrar_.Add(prefs::kOrbitTabCloseButtons, changed);
  registrar_.Add(prefs::kOrbitTabSpeakerMutes, changed);
}

bool OrbitTabOptions::close_buttons() const {
  return IsOn(prefs::kOrbitTabCloseButtons);
}

bool OrbitTabOptions::middle_click_closes() const {
  return IsOn(prefs::kOrbitTabMiddleClickCloses);
}

bool OrbitTabOptions::speaker_mutes() const {
  return IsOn(prefs::kOrbitTabSpeakerMutes);
}

bool OrbitTabOptions::IsOn(const char* pref) const {
  const PrefService* prefs = registrar_.prefs();
  return !prefs || prefs->GetBoolean(pref);
}
