// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#ifndef CHROME_BROWSER_UI_ORBIT_FOCUS_MODE_H_
#define CHROME_BROWSER_UI_ORBIT_FOCUS_MODE_H_

#include <cstddef>
#include <memory>
#include <string>

#include "base/functional/callback.h"
#include "base/memory/raw_ptr.h"
#include "base/scoped_observation.h"
#include "base/timer/timer.h"
#include "ui/base/unowned_user_data/scoped_unowned_user_data.h"
#include "ui/events/event_observer.h"
#include "ui/views/widget/widget.h"
#include "ui/views/widget/widget_observer.h"

class BrowserWindowInterface;

namespace views {
class EventMonitor;
class View;
}  // namespace views

namespace orbit {

// Focus mode: a window shows its tabs and the page. The toolbar and the
// bookmarks bar come back, over the page, while the pointer rests at the top of
// the window and while they are in use. Orbit's rail stays hidden.
class FocusMode : public ui::EventObserver, public views::WidgetObserver {
 public:
  DECLARE_USER_DATA(FocusMode);

  // Null for windows without tabs and a toolbar.
  static FocusMode* From(BrowserWindowInterface* browser);

  static std::u16string Label();

  // `toolbar_row` is a child of `window_view`, and `below` is the child it is
  // drawn directly beneath while it lies over the page. `can_hide` tells
  // whether the window has its tabs above the toolbar and is not fullscreen.
  // `layout` lays the window out at once.
  FocusMode(ui::UnownedUserDataHost& host,
            views::View* window_view,
            views::View* toolbar_row,
            views::View* below,
            base::RepeatingCallback<bool()> can_hide,
            base::RepeatingClosure layout);
  FocusMode(const FocusMode&) = delete;
  FocusMode& operator=(const FocusMode&) = delete;
  ~FocusMode() override;

  void Toggle();
  bool enabled() const { return enabled_; }

  // Whether focus mode can change anything in this window now.
  bool IsAvailable() const;

  // Whether the page has the toolbar's place.
  bool IsActive() const { return active_; }
  bool HidesToolbar() const { return active_ && !revealed_; }

  // Shows the toolbar until it is no longer in use.
  void Reveal();

  // Call when what `can_hide` looks at has changed.
  void Update();

  // ui::EventObserver:
  void OnEvent(const ui::Event& event) override;

  // views::WidgetObserver:
  void OnWidgetDestroying(views::Widget* widget) override;

 private:
  void Start();
  void Stop();
  void RevealIfPointerRests();
  void HideIfUnused();
  bool IsPointerAtTop() const;
  bool IsToolbarInUse() const;

  const raw_ptr<views::View> window_view_;
  const raw_ptr<views::View> toolbar_row_;
  const raw_ptr<views::View> below_;
  const base::RepeatingCallback<bool()> can_hide_;
  const base::RepeatingClosure layout_;

  bool enabled_ = false;
  bool active_ = false;
  bool revealed_ = false;
  int unused_checks_ = 0;
  size_t toolbar_row_index_ = 0;

  std::unique_ptr<views::EventMonitor> pointer_monitor_;
  base::OneShotTimer rest_timer_;
  base::RepeatingTimer use_timer_;
  base::ScopedObservation<views::Widget, views::WidgetObserver>
      widget_observation_{this};
  ui::ScopedUnownedUserData<FocusMode> scoped_unowned_user_data_;
};

}  // namespace orbit

#endif  // CHROME_BROWSER_UI_ORBIT_FOCUS_MODE_H_
