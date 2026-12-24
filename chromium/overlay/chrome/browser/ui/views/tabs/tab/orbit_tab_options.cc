// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "chrome/browser/ui/views/tabs/tab/orbit_tab_options.h"

#include <algorithm>
#include <optional>

#include "base/functional/callback.h"
#include "base/i18n/rtl.h"
#include "cc/paint/paint_flags.h"
#include "chrome/browser/orbit_containers/containers.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/common/pref_names.h"
#include "components/prefs/pref_service.h"
#include "components/tabs/public/tab_interface.h"
#include "third_party/skia/include/core/SkColor.h"
#include "ui/gfx/canvas.h"
#include "ui/gfx/geometry/rect.h"
#include "ui/gfx/geometry/rect_f.h"

namespace {

void PaintLine(gfx::Canvas* canvas,
               const gfx::RectF& line,
               const tabs::TabInterface* tab) {
  const std::optional<orbit::Container> container =
      tab ? orbit::GetContainer(tab->GetContents()) : std::nullopt;
  if (!container || line.IsEmpty()) {
    return;
  }
  cc::PaintFlags flags;
  flags.setAntiAlias(true);
  flags.setColor(orbit::GetColorValue(container->color));
  canvas->DrawRoundRect(line, 1.0f, flags);
}

}  // namespace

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
  registrar_.Add(orbit::kContainersPref, changed);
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

void PaintContainerLine(gfx::Canvas* canvas,
                        const gfx::RectF& pill,
                        const tabs::TabInterface* tab) {
  const float inset = std::min(16.0f, pill.width() / 4);
  PaintLine(canvas,
            gfx::RectF(pill.x() + inset, pill.y() + 1.0f,
                       pill.width() - 2 * inset, 2.0f),
            tab);
}

void PaintVerticalContainerLine(gfx::Canvas* canvas,
                                const gfx::Rect& bounds,
                                const tabs::TabInterface* tab) {
  const float inset = bounds.height() / 4.0f;
  const float x = base::i18n::IsRTL() ? bounds.right() - 4.0f : 2.0f;
  PaintLine(canvas,
            gfx::RectF(x, bounds.y() + inset, 2.0f,
                       bounds.height() - 2 * inset),
            tab);
}
