// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#ifndef CHROME_BROWSER_UI_VIEWS_TABS_TAB_ORBIT_TAB_OPTIONS_H_
#define CHROME_BROWSER_UI_VIEWS_TABS_TAB_ORBIT_TAB_OPTIONS_H_

#include "base/functional/callback_forward.h"
#include "components/prefs/pref_change_registrar.h"

class BrowserWindowInterface;

// What the mouse can do on a tab, from Settings > Appearance.
class OrbitTabOptions {
 public:
  OrbitTabOptions();
  OrbitTabOptions(const OrbitTabOptions&) = delete;
  OrbitTabOptions& operator=(const OrbitTabOptions&) = delete;
  ~OrbitTabOptions();

  // `changed` runs when an option that shows on the tab itself changes.
  void Init(BrowserWindowInterface* browser, base::RepeatingClosure changed);

  bool close_buttons() const;
  bool middle_click_closes() const;
  bool speaker_mutes() const;

 private:
  bool IsOn(const char* pref) const;

  PrefChangeRegistrar registrar_;
};

#endif  // CHROME_BROWSER_UI_VIEWS_TABS_TAB_ORBIT_TAB_OPTIONS_H_
