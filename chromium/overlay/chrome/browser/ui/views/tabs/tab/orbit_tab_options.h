// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#ifndef CHROME_BROWSER_UI_VIEWS_TABS_TAB_ORBIT_TAB_OPTIONS_H_
#define CHROME_BROWSER_UI_VIEWS_TABS_TAB_ORBIT_TAB_OPTIONS_H_

#include "base/functional/callback_forward.h"
#include "components/prefs/pref_change_registrar.h"

class BrowserWindowInterface;

namespace gfx {
class Canvas;
class Rect;
class RectF;
}  // namespace gfx

namespace tabs {
class TabInterface;
}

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

// Draws the line in the color of the tab's container: at the top of `pill`, or
// on the leading edge of a tab in the vertical strip.
void PaintContainerLine(gfx::Canvas* canvas,
                        const gfx::RectF& pill,
                        const tabs::TabInterface* tab);
void PaintVerticalContainerLine(gfx::Canvas* canvas,
                                const gfx::Rect& bounds,
                                const tabs::TabInterface* tab);

#endif  // CHROME_BROWSER_UI_VIEWS_TABS_TAB_ORBIT_TAB_OPTIONS_H_
