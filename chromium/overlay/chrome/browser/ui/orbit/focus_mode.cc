// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "chrome/browser/ui/orbit/focus_mode.h"

#include <algorithm>
#include <optional>
#include <utility>

#include "base/functional/bind.h"
#include "base/i18n/rtl.h"
#include "base/strings/string_util.h"
#include "base/time/time.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "ui/compositor/layer.h"
#include "ui/compositor/scoped_layer_animation_settings.h"
#include "ui/display/screen.h"
#include "ui/events/event.h"
#include "ui/gfx/animation/animation.h"
#include "ui/gfx/geometry/point.h"
#include "ui/gfx/geometry/rect.h"
#include "ui/views/bubble/bubble_dialog_delegate_view.h"
#include "ui/views/controls/menu/menu_controller.h"
#include "ui/views/event_monitor.h"
#include "ui/views/focus/focus_manager.h"
#include "ui/views/view.h"
#include "ui/views/widget/widget_delegate.h"

namespace orbit {

namespace {

// How far below the tabs the pointer still counts as at the top.
constexpr int kPageEdge = 6;
// How far the pointer can leave the toolbar before it is put away.
constexpr int kToolbarMargin = 24;
// Passing over the tabs is not a request for the toolbar.
constexpr base::TimeDelta kRest = base::Milliseconds(300);
constexpr base::TimeDelta kUseCheck = base::Milliseconds(200);
constexpr int kUnusedChecksToHide = 2;
constexpr base::TimeDelta kFadeIn = base::Milliseconds(120);

}  // namespace

DEFINE_USER_DATA(FocusMode);

// static
FocusMode* FocusMode::From(BrowserWindowInterface* browser) {
  return browser ? Get(browser->GetUnownedUserDataHost()) : nullptr;
}

// static
std::u16string FocusMode::Label() {
  return base::StartsWith(base::i18n::GetConfiguredLocale(), "ar")
             ? u"\u0648\u0636\u0639 \u0627\u0644\u062a\u0631\u0643\u064a\u0632"
             : u"Focus mode";
}

FocusMode::FocusMode(ui::UnownedUserDataHost& host,
                     views::View* window_view,
                     views::View* toolbar_row,
                     views::View* below,
                     base::RepeatingCallback<bool()> can_hide,
                     base::RepeatingClosure layout)
    : window_view_(window_view),
      toolbar_row_(toolbar_row),
      below_(below),
      can_hide_(std::move(can_hide)),
      layout_(std::move(layout)),
      scoped_unowned_user_data_(host, *this) {}

FocusMode::~FocusMode() = default;

void FocusMode::Toggle() {
  enabled_ = !enabled_;
  Update();
}

bool FocusMode::IsAvailable() const {
  return can_hide_.Run();
}

void FocusMode::Reveal() {
  if (!active_) {
    return;
  }
  unused_checks_ = 0;
  rest_timer_.Stop();
  if (revealed_) {
    return;
  }
  revealed_ = true;
  layout_.Run();
  if (toolbar_row_->layer() && gfx::Animation::ShouldRenderRichAnimation()) {
    toolbar_row_->layer()->SetOpacity(0.0f);
    ui::ScopedLayerAnimationSettings fade(
        toolbar_row_->layer()->GetAnimator());
    fade.SetTransitionDuration(kFadeIn);
    toolbar_row_->layer()->SetOpacity(1.0f);
  }
  use_timer_.Start(
      FROM_HERE, kUseCheck,
      base::BindRepeating(&FocusMode::HideIfUnused, base::Unretained(this)));
}

void FocusMode::Update() {
  const bool active = enabled_ && can_hide_.Run();
  if (active == active_) {
    return;
  }
  if (active) {
    Start();
  } else {
    Stop();
  }
  layout_.Run();
}

void FocusMode::OnEvent(const ui::Event& event) {
  if (event.type() != ui::EventType::kMouseMoved || revealed_ ||
      !IsPointerAtTop()) {
    rest_timer_.Stop();
    return;
  }
  if (!rest_timer_.IsRunning()) {
    rest_timer_.Start(FROM_HERE, kRest,
                      base::BindOnce(&FocusMode::RevealIfPointerRests,
                                     base::Unretained(this)));
  }
}

void FocusMode::OnWidgetDestroying(views::Widget* widget) {
  pointer_monitor_.reset();
  rest_timer_.Stop();
  use_timer_.Stop();
  widget_observation_.Reset();
}

// The toolbar row gets a layer and a place above the page, so that it can lie
// over it. It starts shown, and is put away once the pointer has left it.
void FocusMode::Start() {
  views::Widget* const widget = window_view_->GetWidget();
  const std::optional<size_t> index = window_view_->GetIndexOf(toolbar_row_);
  const std::optional<size_t> below = window_view_->GetIndexOf(below_);
  if (!widget || !index || !below || *index + 1 >= *below) {
    return;
  }
  active_ = true;
  toolbar_row_index_ = *index;
  views::View* const after = window_view_->children()[*index + 1];
  toolbar_row_->SetPaintToLayer();
  toolbar_row_->layer()->SetFillsBoundsOpaquely(false);
  window_view_->ReorderChildView(toolbar_row_, *below - 1);
  toolbar_row_->InsertBeforeInFocusList(after);

  if (!widget_observation_.IsObserving()) {
    widget_observation_.Observe(widget);
  }
  pointer_monitor_ = views::EventMonitor::CreateWindowMonitor(
      this, widget->GetNativeWindow(),
      {ui::EventType::kMouseMoved, ui::EventType::kMousePressed,
       ui::EventType::kMouseDragged, ui::EventType::kMouseExited});
  Reveal();
}

void FocusMode::Stop() {
  active_ = false;
  revealed_ = false;
  pointer_monitor_.reset();
  rest_timer_.Stop();
  use_timer_.Stop();
  // In fullscreen on Mac the row is in a window of its own, which looks after
  // its layer and puts it back in its first place.
  if (toolbar_row_->parent() == window_view_) {
    toolbar_row_->DestroyLayer();
    window_view_->ReorderChildView(toolbar_row_, toolbar_row_index_);
  }
}

void FocusMode::RevealIfPointerRests() {
  if (IsPointerAtTop()) {
    Reveal();
  }
}

void FocusMode::HideIfUnused() {
  if (IsToolbarInUse()) {
    unused_checks_ = 0;
    return;
  }
  if (++unused_checks_ < kUnusedChecksToHide) {
    return;
  }
  use_timer_.Stop();
  revealed_ = false;
  layout_.Run();
}

bool FocusMode::IsPointerAtTop() const {
  gfx::Rect top = window_view_->GetBoundsInScreen();
  top.set_height(std::max(
      0, toolbar_row_->GetBoundsInScreen().y() + kPageEdge - top.y()));
  return top.Contains(display::Screen::Get()->GetCursorScreenPoint());
}

bool FocusMode::IsToolbarInUse() const {
  views::Widget* const widget = window_view_->GetWidget();
  if (!widget) {
    return false;
  }

  gfx::Rect toolbar = toolbar_row_->GetBoundsInScreen();
  toolbar.Outset(kToolbarMargin);
  if (IsPointerAtTop() ||
      toolbar.Contains(display::Screen::Get()->GetCursorScreenPoint()) ||
      widget->HasCapture() || views::MenuController::GetActiveInstance()) {
    return true;
  }

  const views::View* const focused =
      widget->GetFocusManager() ? widget->GetFocusManager()->GetFocusedView()
                                : nullptr;
  if (focused && toolbar_row_->Contains(focused)) {
    return true;
  }

  return std::ranges::any_of(
      views::Widget::GetAllOwnedWidgets(widget->GetNativeView()),
      [&](views::Widget* owned) {
        views::BubbleDialogDelegate* const bubble =
            owned->IsVisible() && owned->widget_delegate()
                ? owned->widget_delegate()->AsBubbleDialogDelegate()
                : nullptr;
        return bubble && bubble->GetAnchorView() &&
               toolbar_row_->Contains(bubble->GetAnchorView());
      });
}

}  // namespace orbit
