// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "chrome/browser/ui/orbit/shortcuts.h"

#include <algorithm>
#include <optional>
#include <set>
#include <string>
#include <utility>

#include "base/i18n/icubridge/default_icu_locale.h"
#include "base/i18n/rtl.h"
#include "base/strings/string_util.h"
#include "build/build_config.h"
#include "chrome/app/chrome_command_ids.h"
#include "chrome/browser/ui/actions/command_id_to_action_id.h"
#include "components/prefs/pref_registry_simple.h"
#include "components/prefs/pref_service.h"
#include "components/prefs/scoped_user_pref_update.h"
#include "ui/actions/actions.h"
#include "ui/base/accelerators/accelerator.h"
#include "ui/events/event_constants.h"
#include "ui/events/keycodes/keyboard_codes.h"

namespace orbit {

namespace {

constexpr int kKey = 0xff;
constexpr int kShift = 0x100;
constexpr int kCtrl = 0x200;
constexpr int kAlt = 0x400;

struct Label {
  const char16_t* english;
  const char16_t* arabic;
};

struct Command {
  int id;
  // Index in kGroups.
  int group;
  // In Local State.
  const char* name;
  const char16_t* english;
  const char16_t* arabic;
};

constexpr Command kCommands[] = {
    {IDC_NEW_TAB, 0, "new_tab",
     u"New tab",
     u"\u0639\u0644\u0627\u0645\u0629 \u062a\u0628\u0648\u064a\u0628 "
     u"\u062c\u062f\u064a\u062f\u0629"},
    {IDC_CLOSE_TAB, 0, "close_tab",
     u"Close tab",
     u"\u0625\u063a\u0644\u0627\u0642 \u0639\u0644\u0627\u0645\u0629 "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628"},
    {IDC_RESTORE_TAB, 0, "restore_tab",
     u"Reopen closed tab",
     u"\u0625\u0639\u0627\u062f\u0629 \u0641\u062a\u062d "
     u"\u0639\u0644\u0627\u0645\u0629 \u062a\u0628\u0648\u064a\u0628 "
     u"\u0645\u063a\u0644\u0642\u0629"},
    {IDC_DUPLICATE_TAB, 0, "duplicate_tab",
     u"Duplicate tab",
     u"\u062a\u0643\u0631\u0627\u0631 \u0639\u0644\u0627\u0645\u0629 "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628"},
    {IDC_SELECT_NEXT_TAB, 0, "next_tab",
     u"Next tab",
     u"\u0639\u0644\u0627\u0645\u0629 "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 "
     u"\u0627\u0644\u062a\u0627\u0644\u064a\u0629"},
    {IDC_SELECT_PREVIOUS_TAB, 0, "previous_tab",
     u"Previous tab",
     u"\u0639\u0644\u0627\u0645\u0629 "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 "
     u"\u0627\u0644\u0633\u0627\u0628\u0642\u0629"},
    {IDC_SELECT_TAB_0, 0, "tab_1",
     u"Tab 1",
     u"\u0639\u0644\u0627\u0645\u0629 "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 1"},
    {IDC_SELECT_TAB_1, 0, "tab_2",
     u"Tab 2",
     u"\u0639\u0644\u0627\u0645\u0629 "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 2"},
    {IDC_SELECT_TAB_2, 0, "tab_3",
     u"Tab 3",
     u"\u0639\u0644\u0627\u0645\u0629 "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 3"},
    {IDC_SELECT_TAB_3, 0, "tab_4",
     u"Tab 4",
     u"\u0639\u0644\u0627\u0645\u0629 "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 4"},
    {IDC_SELECT_TAB_4, 0, "tab_5",
     u"Tab 5",
     u"\u0639\u0644\u0627\u0645\u0629 "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 5"},
    {IDC_SELECT_TAB_5, 0, "tab_6",
     u"Tab 6",
     u"\u0639\u0644\u0627\u0645\u0629 "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 6"},
    {IDC_SELECT_TAB_6, 0, "tab_7",
     u"Tab 7",
     u"\u0639\u0644\u0627\u0645\u0629 "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 7"},
    {IDC_SELECT_TAB_7, 0, "tab_8",
     u"Tab 8",
     u"\u0639\u0644\u0627\u0645\u0629 "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 8"},
    {IDC_SELECT_LAST_TAB, 0, "last_tab",
     u"Last tab",
     u"\u0639\u0644\u0627\u0645\u0629 "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 "
     u"\u0627\u0644\u0623\u062e\u064a\u0631\u0629"},
    {IDC_MOVE_TAB_NEXT, 0, "move_tab_forward",
     u"Move tab forward",
     u"\u0646\u0642\u0644 \u0639\u0644\u0627\u0645\u0629 "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 "
     u"\u0644\u0644\u0623\u0645\u0627\u0645"},
    {IDC_MOVE_TAB_PREVIOUS, 0, "move_tab_back",
     u"Move tab back",
     u"\u0646\u0642\u0644 \u0639\u0644\u0627\u0645\u0629 "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 "
     u"\u0644\u0644\u062e\u0644\u0641"},
    {IDC_WINDOW_PIN_TAB, 0, "pin_tab",
     u"Pin or unpin tab",
     u"\u062a\u062b\u0628\u064a\u062a \u0639\u0644\u0627\u0645\u0629 "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 \u0623\u0648 "
     u"\u0625\u0644\u063a\u0627\u0621 "
     u"\u062a\u062b\u0628\u064a\u062a\u0647\u0627"},
    {IDC_WINDOW_MUTE_SITE, 0, "mute_site",
     u"Mute or unmute site",
     u"\u0643\u062a\u0645 \u0635\u0648\u062a "
     u"\u0627\u0644\u0645\u0648\u0642\u0639 \u0623\u0648 "
     u"\u0625\u0639\u0627\u062f\u062a\u0647"},
    {IDC_WINDOW_CLOSE_OTHER_TABS, 0, "close_other_tabs",
     u"Close other tabs",
     u"\u0625\u063a\u0644\u0627\u0642 \u0639\u0644\u0627\u0645\u0627\u062a "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 "
     u"\u0627\u0644\u0623\u062e\u0631\u0649"},
    {IDC_WINDOW_CLOSE_TABS_TO_RIGHT, 0, "close_tabs_after",
     u"Close the tabs after this one",
     u"\u0625\u063a\u0644\u0627\u0642 \u0639\u0644\u0627\u0645\u0627\u062a "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 "
     u"\u0627\u0644\u062a\u0627\u0644\u064a\u0629 \u0644\u0647\u0630\u0647"},
    {IDC_TAB_SEARCH, 0, "search_tabs",
     u"Search tabs",
     u"\u0627\u0644\u0628\u062d\u062b \u0641\u064a "
     u"\u0639\u0644\u0627\u0645\u0627\u062a "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628"},
    {IDC_NEW_SPLIT_TAB, 0, "split_view",
     u"New split view with current tab",
     u"\u0639\u0631\u0636 \u0645\u0642\u0633\u0648\u0645 "
     u"\u062c\u062f\u064a\u062f \u0645\u0639 \u0639\u0644\u0627\u0645\u0629 "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 "
     u"\u0627\u0644\u062d\u0627\u0644\u064a\u0629"},
    {IDC_CREATE_NEW_TAB_GROUP, 0, "new_group",
     u"New tab group",
     u"\u0645\u062c\u0645\u0648\u0639\u0629 "
     u"\u0639\u0644\u0627\u0645\u0627\u062a \u062a\u0628\u0648\u064a\u0628 "
     u"\u062c\u062f\u064a\u062f\u0629"},
    {IDC_ADD_NEW_TAB_TO_GROUP, 0, "new_tab_in_group",
     u"New tab in the group",
     u"\u0639\u0644\u0627\u0645\u0629 \u062a\u0628\u0648\u064a\u0628 "
     u"\u062c\u062f\u064a\u062f\u0629 \u0641\u064a "
     u"\u0627\u0644\u0645\u062c\u0645\u0648\u0639\u0629"},
    {IDC_FOCUS_NEXT_TAB_GROUP, 0, "next_group",
     u"Next tab group",
     u"\u0627\u0644\u0645\u062c\u0645\u0648\u0639\u0629 "
     u"\u0627\u0644\u062a\u0627\u0644\u064a\u0629"},
    {IDC_FOCUS_PREV_TAB_GROUP, 0, "previous_group",
     u"Previous tab group",
     u"\u0627\u0644\u0645\u062c\u0645\u0648\u0639\u0629 "
     u"\u0627\u0644\u0633\u0627\u0628\u0642\u0629"},
    {IDC_CLOSE_TAB_GROUP, 0, "close_group",
     u"Close tab group",
     u"\u0625\u063a\u0644\u0627\u0642 "
     u"\u0627\u0644\u0645\u062c\u0645\u0648\u0639\u0629"},
    {IDC_TOGGLE_VERTICAL_TABS_COLLAPSE, 0, "collapse_vertical_tabs",
     u"Collapse or expand vertical tabs",
     u"\u0637\u064a \u0639\u0644\u0627\u0645\u0627\u062a "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628 "
     u"\u0627\u0644\u0639\u0645\u0648\u062f\u064a\u0629 \u0623\u0648 "
     u"\u062a\u0648\u0633\u064a\u0639\u0647\u0627"},
    {IDC_NEW_WINDOW, 1, "new_window",
     u"New window",
     u"\u0646\u0627\u0641\u0630\u0629 \u062c\u062f\u064a\u062f\u0629"},
    {IDC_NEW_INCOGNITO_WINDOW, 1, "new_private_window",
     u"New private window",
     u"\u0646\u0627\u0641\u0630\u0629 \u062e\u0627\u0635\u0629 "
     u"\u062c\u062f\u064a\u062f\u0629"},
    {IDC_CLOSE_WINDOW, 1, "close_window",
     u"Close window",
     u"\u0625\u063a\u0644\u0627\u0642 "
     u"\u0627\u0644\u0646\u0627\u0641\u0630\u0629"},
    {IDC_NAME_WINDOW, 1, "name_window",
     u"Name window",
     u"\u062a\u0633\u0645\u064a\u0629 "
     u"\u0627\u0644\u0646\u0627\u0641\u0630\u0629"},
    {IDC_FULLSCREEN, 1, "full_screen",
     u"Full screen",
     u"\u0645\u0644\u0621 \u0627\u0644\u0634\u0627\u0634\u0629"},
    {IDC_ORBIT_FOCUS_MODE, 1, "focus_mode",
     u"Focus mode",
     u"\u0648\u0636\u0639 \u0627\u0644\u062a\u0631\u0643\u064a\u0632"},
    {IDC_ORBIT_WORKSPACES, 1, "workspaces",
     u"Workspaces",
     u"\u0645\u0633\u0627\u062d\u0627\u062a \u0627\u0644\u0639\u0645\u0644"},
    {IDC_SHOW_AVATAR_MENU, 1, "profiles",
     u"Profiles",
     u"\u0627\u0644\u0645\u0644\u0641\u0627\u062a "
     u"\u0627\u0644\u0634\u062e\u0635\u064a\u0629"},
    {IDC_SHOW_APP_MENU, 1, "menu",
     u"Orbit menu",
     u"\u0642\u0627\u0626\u0645\u0629 Orbit"},
    {IDC_EXIT, 1, "exit",
     u"Exit Orbit",
     u"\u0627\u0644\u062e\u0631\u0648\u062c \u0645\u0646 Orbit"},
    {IDC_BACK, 2, "back",
     u"Back",
     u"\u0631\u062c\u0648\u0639"},
    {IDC_FORWARD, 2, "forward",
     u"Forward",
     u"\u062a\u0642\u062f\u0645"},
    {IDC_RELOAD, 2, "reload",
     u"Reload",
     u"\u0625\u0639\u0627\u062f\u0629 \u062a\u062d\u0645\u064a\u0644"},
    {IDC_RELOAD_BYPASSING_CACHE, 2, "reload_all",
     u"Reload everything again",
     u"\u0625\u0639\u0627\u062f\u0629 \u062a\u062d\u0645\u064a\u0644 "
     u"\u0643\u0644 \u0634\u064a\u0621 \u0645\u0646 \u062c\u062f\u064a\u062f"},
    {IDC_HOME, 2, "home",
     u"Home page",
     u"\u0627\u0644\u0635\u0641\u062d\u0629 "
     u"\u0627\u0644\u0631\u0626\u064a\u0633\u064a\u0629"},
    {IDC_FIND, 2, "find",
     u"Find in page",
     u"\u0628\u062d\u062b \u0641\u064a \u0627\u0644\u0635\u0641\u062d\u0629"},
    {IDC_FIND_NEXT, 2, "find_next",
     u"Find next",
     u"\u0627\u0644\u0646\u062a\u064a\u062c\u0629 "
     u"\u0627\u0644\u062a\u0627\u0644\u064a\u0629"},
    {IDC_FIND_PREVIOUS, 2, "find_previous",
     u"Find previous",
     u"\u0627\u0644\u0646\u062a\u064a\u062c\u0629 "
     u"\u0627\u0644\u0633\u0627\u0628\u0642\u0629"},
    {IDC_ZOOM_PLUS, 2, "zoom_in",
     u"Zoom in",
     u"\u062a\u0643\u0628\u064a\u0631"},
    {IDC_ZOOM_MINUS, 2, "zoom_out",
     u"Zoom out",
     u"\u062a\u0635\u063a\u064a\u0631"},
    {IDC_ZOOM_NORMAL, 2, "zoom_reset",
     u"Normal size",
     u"\u0627\u0644\u062d\u062c\u0645 \u0627\u0644\u0639\u0627\u062f\u064a"},
    {IDC_BOOKMARK_THIS_TAB, 2, "bookmark_tab",
     u"Bookmark this tab",
     u"\u0648\u0636\u0639 \u0625\u0634\u0627\u0631\u0629 "
     u"\u0645\u0631\u062c\u0639\u064a\u0629 \u0639\u0644\u0649 "
     u"\u0639\u0644\u0627\u0645\u0629 "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628"},
    {IDC_BOOKMARK_ALL_TABS, 2, "bookmark_all_tabs",
     u"Bookmark all tabs",
     u"\u0648\u0636\u0639 \u0625\u0634\u0627\u0631\u0629 "
     u"\u0645\u0631\u062c\u0639\u064a\u0629 \u0639\u0644\u0649 \u0643\u0644 "
     u"\u0639\u0644\u0627\u0645\u0627\u062a "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628"},
    {IDC_COPY_URL, 2, "copy_link",
     u"Copy link of the page",
     u"\u0646\u0633\u062e \u0631\u0627\u0628\u0637 "
     u"\u0627\u0644\u0635\u0641\u062d\u0629"},
    {IDC_QRCODE_GENERATOR, 2, "qr_code",
     u"Create QR code",
     u"\u0625\u0646\u0634\u0627\u0621 \u0631\u0645\u0632 "
     u"\u0627\u0633\u062a\u062c\u0627\u0628\u0629 "
     u"\u0633\u0631\u064a\u0639\u0629"},
    {IDC_ORBIT_SCREENSHOT, 2, "screenshot",
     u"Screenshot of visible area",
     u"\u0644\u0642\u0637\u0629 \u0634\u0627\u0634\u0629 "
     u"\u0644\u0644\u062c\u0632\u0621 \u0627\u0644\u0638\u0627\u0647\u0631"},
    {IDC_ORBIT_FULL_PAGE_SCREENSHOT, 2, "full_page_screenshot",
     u"Screenshot of full page",
     u"\u0644\u0642\u0637\u0629 \u0634\u0627\u0634\u0629 "
     u"\u0644\u0644\u0635\u0641\u062d\u0629 \u0643\u0627\u0645\u0644\u0629"},
    {IDC_SHOW_READING_MODE_KEYBOARD, 2, "reading_mode",
     u"Reading mode in the side panel",
     u"\u0648\u0636\u0639 \u0627\u0644\u0642\u0631\u0627\u0621\u0629 "
     u"\u0641\u064a \u0627\u0644\u0644\u0648\u062d\u0629 "
     u"\u0627\u0644\u062c\u0627\u0646\u0628\u064a\u0629"},
    {IDC_SHOW_TRANSLATE, 2, "translate",
     u"Translate",
     u"\u062a\u0631\u062c\u0645\u0629"},
    {IDC_CARET_BROWSING_TOGGLE, 2, "caret_browsing",
     u"Move through pages with a text cursor",
     u"\u0627\u0644\u062a\u0646\u0642\u0644 \u0641\u064a "
     u"\u0627\u0644\u0635\u0641\u062d\u0627\u062a "
     u"\u0628\u0645\u0624\u0634\u0631 \u0627\u0644\u0646\u0635"},
    {IDC_OPEN_FILE, 2, "open_file",
     u"Open file",
     u"\u0641\u062a\u062d \u0645\u0644\u0641"},
    {IDC_SAVE_PAGE, 2, "save_page",
     u"Save page",
     u"\u062d\u0641\u0638 \u0627\u0644\u0635\u0641\u062d\u0629"},
    {IDC_PRINT, 2, "print",
     u"Print",
     u"\u0637\u0628\u0627\u0639\u0629"},
    {IDC_BASIC_PRINT, 2, "system_print",
     u"Print with the system's window",
     u"\u0627\u0644\u0637\u0628\u0627\u0639\u0629 "
     u"\u0628\u0646\u0627\u0641\u0630\u0629 "
     u"\u0627\u0644\u0646\u0638\u0627\u0645"},
    {IDC_FOCUS_LOCATION, 3, "address_bar",
     u"Address bar",
     u"\u0634\u0631\u064a\u0637 "
     u"\u0627\u0644\u0639\u0646\u0627\u0648\u064a\u0646"},
    {IDC_FOCUS_SEARCH, 3, "address_bar_search",
     u"Search from the address bar",
     u"\u0627\u0644\u0628\u062d\u062b \u0645\u0646 \u0634\u0631\u064a\u0637 "
     u"\u0627\u0644\u0639\u0646\u0627\u0648\u064a\u0646"},
    {IDC_FOCUS_TOOLBAR, 3, "toolbar",
     u"Toolbar",
     u"\u0634\u0631\u064a\u0637 \u0627\u0644\u0623\u062f\u0648\u0627\u062a"},
    {IDC_FOCUS_BOOKMARKS, 3, "bookmarks_bar",
     u"Bookmarks bar",
     u"\u0634\u0631\u064a\u0637 "
     u"\u0627\u0644\u0625\u0634\u0627\u0631\u0627\u062a "
     u"\u0627\u0644\u0645\u0631\u062c\u0639\u064a\u0629"},
    {IDC_FOCUS_WEB_CONTENTS_PANE, 3, "page",
     u"Page",
     u"\u0627\u0644\u0635\u0641\u062d\u0629"},
    {IDC_FOCUS_NEXT_PANE, 3, "next_part",
     u"Next part of the window",
     u"\u0627\u0644\u062c\u0632\u0621 \u0627\u0644\u062a\u0627\u0644\u064a "
     u"\u0645\u0646 \u0627\u0644\u0646\u0627\u0641\u0630\u0629"},
    {IDC_FOCUS_PREVIOUS_PANE, 3, "previous_part",
     u"Previous part of the window",
     u"\u0627\u0644\u062c\u0632\u0621 \u0627\u0644\u0633\u0627\u0628\u0642 "
     u"\u0645\u0646 \u0627\u0644\u0646\u0627\u0641\u0630\u0629"},
    {IDC_OPTIONS, 4, "settings",
     u"Settings",
     u"\u0627\u0644\u0625\u0639\u062f\u0627\u062f\u0627\u062a"},
    {IDC_SHOW_HISTORY, 4, "history",
     u"History",
     u"\u0627\u0644\u0633\u062c\u0644"},
    {IDC_SHOW_DOWNLOADS, 4, "downloads",
     u"Downloads",
     u"\u0627\u0644\u062a\u0646\u0632\u064a\u0644\u0627\u062a"},
    {IDC_SHOW_BOOKMARK_MANAGER, 4, "bookmarks",
     u"Bookmarks",
     u"\u0627\u0644\u0625\u0634\u0627\u0631\u0627\u062a "
     u"\u0627\u0644\u0645\u0631\u062c\u0639\u064a\u0629"},
    {IDC_SHOW_BOOKMARK_BAR, 4, "show_bookmarks_bar",
     u"Show or hide the bookmarks bar",
     u"\u0625\u0638\u0647\u0627\u0631 \u0634\u0631\u064a\u0637 "
     u"\u0627\u0644\u0625\u0634\u0627\u0631\u0627\u062a "
     u"\u0627\u0644\u0645\u0631\u062c\u0639\u064a\u0629 \u0623\u0648 "
     u"\u0625\u062e\u0641\u0627\u0624\u0647"},
    {IDC_MANAGE_EXTENSIONS, 4, "extensions",
     u"Extensions",
     u"\u0627\u0644\u0625\u0636\u0627\u0641\u0627\u062a"},
    {IDC_VIEW_PASSWORDS, 4, "passwords",
     u"Passwords",
     u"\u0643\u0644\u0645\u0627\u062a \u0627\u0644\u0645\u0631\u0648\u0631"},
    {IDC_CLEAR_BROWSING_DATA, 4, "delete_data",
     u"Delete browsing data",
     u"\u062d\u0630\u0641 \u0628\u064a\u0627\u0646\u0627\u062a "
     u"\u0627\u0644\u062a\u0635\u0641\u062d"},
    {IDC_TASK_MANAGER_SHORTCUT, 4, "task_manager",
     u"Task manager",
     u"\u0645\u062f\u064a\u0631 \u0627\u0644\u0645\u0647\u0627\u0645"},
    {IDC_HELP_PAGE_VIA_KEYBOARD, 4, "help",
     u"Help",
     u"\u0627\u0644\u0645\u0633\u0627\u0639\u062f\u0629"},
    {IDC_DEV_TOOLS, 4, "developer_tools",
     u"Developer tools",
     u"\u0623\u062f\u0648\u0627\u062a \u0627\u0644\u0645\u0637\u0648\u0631"},
    {IDC_DEV_TOOLS_TOGGLE, 4, "developer_tools_toggle",
     u"Developer tools, open or close",
     u"\u0623\u062f\u0648\u0627\u062a "
     u"\u0627\u0644\u0645\u0637\u0648\u0631\u060c \u0641\u062a\u062d "
     u"\u0623\u0648 \u0625\u063a\u0644\u0627\u0642"},
    {IDC_DEV_TOOLS_CONSOLE, 4, "console",
     u"Console",
     u"\u0648\u062d\u062f\u0629 \u0627\u0644\u062a\u062d\u0643\u0645"},
    {IDC_DEV_TOOLS_INSPECT, 4, "inspect",
     u"Inspect an element",
     u"\u0641\u062d\u0635 \u0639\u0646\u0635\u0631"},
    {IDC_VIEW_SOURCE, 4, "page_source",
     u"Page source",
     u"\u0645\u0635\u062f\u0631 \u0627\u0644\u0635\u0641\u062d\u0629"},
};

constexpr Label kGroups[] = {
    {u"Tabs",
     u"\u0639\u0644\u0627\u0645\u0627\u062a "
     u"\u0627\u0644\u062a\u0628\u0648\u064a\u0628"},
    {u"Windows",
     u"\u0627\u0644\u0646\u0648\u0627\u0641\u0630"},
    {u"Pages",
     u"\u0627\u0644\u0635\u0641\u062d\u0627\u062a"},
    {u"Moving around the window",
     u"\u0627\u0644\u062a\u0646\u0642\u0644 \u062f\u0627\u062e\u0644 "
     u"\u0627\u0644\u0646\u0627\u0641\u0630\u0629"},
    {u"Orbit's pages and tools",
     u"\u0635\u0641\u062d\u0627\u062a Orbit "
     u"\u0648\u0623\u062f\u0648\u0627\u062a\u0647"},
};

PrefService* g_store = nullptr;

bool IsArabic() {
  return base::i18n::GetDefaultIcuLocale().language_subtag() == "ar";
}

const Command* FindCommand(std::string_view name) {
  for (const Command& command : kCommands) {
    if (name == command.name) {
      return &command;
    }
  }
  return nullptr;
}

const Command* FindCommand(int id) {
  for (const Command& command : kCommands) {
    if (id == command.id) {
      return &command;
    }
  }
  return nullptr;
}

bool IsFunctionKey(int key) {
  return key >= ui::VKEY_F1 && key <= ui::VKEY_F24;
}

bool IsShortcutKey(int key) {
  return IsFunctionKey(key) || (key >= ui::VKEY_0 && key <= ui::VKEY_9) ||
         (key >= ui::VKEY_A && key <= ui::VKEY_Z) ||
         (key >= ui::VKEY_PRIOR && key <= ui::VKEY_DOWN) ||
         (key >= ui::VKEY_OEM_1 && key <= ui::VKEY_OEM_3) ||
         (key >= ui::VKEY_OEM_4 && key <= ui::VKEY_OEM_8) ||
         key == ui::VKEY_OEM_102 || key == ui::VKEY_INSERT ||
         key == ui::VKEY_DELETE || key == ui::VKEY_MULTIPLY ||
         key == ui::VKEY_DIVIDE || key == ui::VKEY_DECIMAL;
}

// The number pad's digits, plus and minus are the same as the main ones.
int WithMainKey(int keys) {
  int key = keys & kKey;
  if (key >= ui::VKEY_NUMPAD0 && key <= ui::VKEY_NUMPAD9) {
    key = key - ui::VKEY_NUMPAD0 + ui::VKEY_0;
  } else if (key == ui::VKEY_ADD) {
    key = ui::VKEY_OEM_PLUS;
  } else if (key == ui::VKEY_SUBTRACT) {
    key = ui::VKEY_OEM_MINUS;
  }
  return key | (keys & (kShift | kCtrl | kAlt));
}

// 0 for the shortcuts that stay as they are: media keys, Esc and Alt alone.
int KeysOf(const AcceleratorMapping& mapping) {
  constexpr int kKnown = ui::EF_SHIFT_DOWN | ui::EF_CONTROL_DOWN |
                         ui::EF_ALT_DOWN | ui::EF_ALTGR_DOWN;
  if (mapping.modifiers & ~kKnown) {
    return 0;
  }
  int keys = mapping.keycode;
  if (mapping.modifiers & ui::EF_SHIFT_DOWN) {
    keys |= kShift;
  }
  if (mapping.modifiers & ui::EF_CONTROL_DOWN) {
    keys |= kCtrl;
  }
  if (mapping.modifiers & (ui::EF_ALT_DOWN | ui::EF_ALTGR_DOWN)) {
    keys |= kAlt;
  }
  keys = WithMainKey(keys);
  if (keys == (ui::VKEY_ESCAPE | kShift)) {
    return keys;
  }
  const int key = keys & kKey;
  const bool complete = IsFunctionKey(key) || (keys & (kCtrl | kAlt));
  return complete && IsShortcutKey(key) ? keys : 0;
}

ui::Accelerator ToAccelerator(int keys) {
  int modifiers = ui::EF_NONE;
  if (keys & kShift) {
    modifiers |= ui::EF_SHIFT_DOWN;
  }
  if (keys & kCtrl) {
    modifiers |= ui::EF_CONTROL_DOWN;
  }
  if (keys & kAlt) {
    modifiers |= ui::EF_ALT_DOWN;
  }
  return ui::Accelerator(static_cast<ui::KeyboardCode>(keys & kKey), modifiers);
}

// Left to right in every language.
std::u16string TextOf(int keys) {
  std::vector<std::u16string> parts =
      ToAccelerator(keys).GetShortcutVectorRepresentation();
  // In a right-to-left interface a sign comes first, for the system's menus.
  if (base::i18n::IsRTL() && parts.size() > 1 && parts.front().size() == 1 &&
      !base::IsAsciiAlphaNumeric(parts.front()[0])) {
    std::ranges::rotate(parts, parts.begin() + 1);
  }
  return base::JoinString(parts, u"+");
}

// One shortcut as the window registers it, with the same keys elsewhere on the
// keyboard.
std::vector<ui::Accelerator> AcceleratorsFor(int keys) {
  const ui::Accelerator main = ToAccelerator(keys);
  const int key = keys & kKey;
  std::vector<ui::Accelerator> all = {main};
  // On Windows, Alt with the number pad types characters.
  if (!BUILDFLAG(IS_WIN) || !(keys & kAlt)) {
    if (key >= ui::VKEY_0 && key <= ui::VKEY_9) {
      all.emplace_back(static_cast<ui::KeyboardCode>(key - ui::VKEY_0 +
                                                     ui::VKEY_NUMPAD0),
                       main.modifiers());
    } else if (key == ui::VKEY_OEM_PLUS) {
      all.emplace_back(ui::VKEY_ADD, main.modifiers());
    } else if (key == ui::VKEY_OEM_MINUS) {
      all.emplace_back(ui::VKEY_SUBTRACT, main.modifiers());
    }
  }
  if ((keys & ~kKey) == kAlt &&
      (key == ui::VKEY_LEFT || key == ui::VKEY_RIGHT)) {
    all.emplace_back(main.key_code(), ui::EF_ALTGR_DOWN);
  }
  return all;
}

// Why `keys` cannot be given to a command: "modifier", "kept" or nothing.
std::string_view ProblemWith(int keys,
                             const std::vector<AcceleratorMapping>& defaults) {
  for (const AcceleratorMapping& mapping : defaults) {
    if (KeysOf(mapping) == keys) {
      return FindCommand(mapping.command_id) ? "" : "kept";
    }
  }
  const int key = keys & kKey;
  if (!IsFunctionKey(key) && !(keys & (kCtrl | kAlt))) {
    return "modifier";
  }
  // Ctrl with Alt is AltGr, which types characters.
  if (!IsShortcutKey(key) || ((keys & kCtrl) && (keys & kAlt)) ||
      keys == (ui::VKEY_F4 | kAlt)) {
    return "kept";
  }
  if (keys & kCtrl) {
    static constexpr int kEditing[] = {
        ui::VKEY_A,    ui::VKEY_C,     ui::VKEY_V,   ui::VKEY_X,
        ui::VKEY_Y,    ui::VKEY_Z,     ui::VKEY_END, ui::VKEY_HOME,
        ui::VKEY_LEFT, ui::VKEY_RIGHT, ui::VKEY_UP,  ui::VKEY_DOWN,
        ui::VKEY_INSERT, ui::VKEY_DELETE};
    if (std::ranges::contains(kEditing, key)) {
      return "kept";
    }
  }
  return "";
}

const base::DictValue& Changes() {
  return g_store->GetDict(kShortcutsPref);
}

bool IsGivenByChange(const base::DictValue& changes, int keys) {
  for (const auto [name, value] : changes) {
    if (value.is_list() && FindCommand(name) &&
        value.GetList().contains(keys)) {
      return true;
    }
  }
  return false;
}

std::vector<int> DefaultKeys(const Command& command,
                             const std::vector<AcceleratorMapping>& defaults) {
  std::vector<int> all;
  for (const AcceleratorMapping& mapping : defaults) {
    const int keys = mapping.command_id == command.id ? KeysOf(mapping) : 0;
    if (keys && !std::ranges::contains(all, keys)) {
      all.push_back(keys);
    }
  }
  return all;
}

std::vector<int> CurrentKeys(const Command& command,
                             const base::DictValue& changes,
                             const std::vector<AcceleratorMapping>& defaults) {
  std::vector<int> all;
  if (const base::ListValue* list = changes.FindList(command.name)) {
    for (const base::Value& value : *list) {
      const int keys = value.GetIfInt().value_or(0);
      if (keys > 0 && ProblemWith(keys, defaults).empty()) {
        all.push_back(keys);
      }
    }
    return all;
  }
  all = DefaultKeys(command, defaults);
  std::erase_if(all,
                [&](int keys) { return IsGivenByChange(changes, keys); });
  return all;
}

void SaveKeys(const Command& command,
              const std::vector<int>& all,
              const std::vector<AcceleratorMapping>& defaults,
              base::DictValue& changes) {
  if (std::ranges::is_permutation(all, DefaultKeys(command, defaults))) {
    changes.Remove(command.name);
    return;
  }
  base::ListValue list;
  for (int keys : all) {
    list.Append(keys);
  }
  changes.Set(command.name, std::move(list));
}

void TakeKeys(int keys, base::DictValue& changes) {
  for (auto [name, value] : changes) {
    if (value.is_list()) {
      value.GetList().EraseValue(base::Value(keys));
    }
  }
}

}  // namespace

void RegisterShortcutPrefs(PrefRegistrySimple* registry) {
  registry->RegisterDictionaryPref(kShortcutsPref);
}

void SetShortcutStore(PrefService* local_state) {
  g_store = local_state;
}

bool HasChangedShortcuts() {
  return g_store && !Changes().empty();
}

std::vector<AcceleratorMapping> GetShortcuts() {
  const std::vector<AcceleratorMapping> defaults = GetDefaultAcceleratorList();
  if (!HasChangedShortcuts()) {
    return defaults;
  }
  const base::DictValue& changes = Changes();
  std::vector<AcceleratorMapping> all;
  std::set<ui::Accelerator> taken;
  for (const Command& command : kCommands) {
    if (!changes.FindList(command.name)) {
      continue;
    }
    for (int keys : CurrentKeys(command, changes, defaults)) {
      for (const ui::Accelerator& accelerator : AcceleratorsFor(keys)) {
        if (taken.insert(accelerator).second) {
          all.push_back({accelerator.key_code(), accelerator.modifiers(),
                         command.id,
                         chrome::GetActionIdForCommandId(command.id)});
        }
      }
    }
  }
  for (const AcceleratorMapping& mapping : defaults) {
    const Command* command = FindCommand(mapping.command_id);
    if (command && changes.FindList(command->name) && KeysOf(mapping)) {
      continue;
    }
    if (!taken.contains(ui::Accelerator(mapping.keycode, mapping.modifiers))) {
      all.push_back(mapping);
    }
  }
  return all;
}

void UpdateActionShortcuts(actions::ActionItem* window_actions) {
  for (const Command& command : kCommands) {
    const std::optional<actions::ActionId> id =
        chrome::GetActionIdForCommandId(command.id);
    actions::ActionItem* item =
        id ? actions::ActionManager::Get().FindAction(*id, window_actions)
           : nullptr;
    if (item) {
      ui::Accelerator accelerator;
      GetAcceleratorForCommandId(command.id, &accelerator);
      item->SetAccelerator(accelerator);
    }
  }
}

base::ListValue DescribeShortcuts() {
  base::ListValue groups;
  if (!g_store) {
    return groups;
  }
  const bool arabic = IsArabic();
  const base::DictValue& changes = Changes();
  const std::vector<AcceleratorMapping> defaults = GetDefaultAcceleratorList();
  for (const Label& group : kGroups) {
    groups.Append(base::DictValue()
                      .Set("title", arabic ? group.arabic : group.english)
                      .Set("commands", base::ListValue()));
  }
  for (const Command& command : kCommands) {
    const std::vector<int> all = CurrentKeys(command, changes, defaults);
    base::ListValue shortcuts;
    for (int keys : all) {
      shortcuts.Append(
          base::DictValue().Set("keys", keys).Set("text", TextOf(keys)));
    }
    groups[command.group].GetDict().FindList("commands")->Append(
        base::DictValue()
            .Set("name", command.name)
            .Set("label", arabic ? command.arabic : command.english)
            .Set("changed", !std::ranges::is_permutation(
                                all, DefaultKeys(command, defaults)))
            .Set("shortcuts", std::move(shortcuts)));
  }
  return groups;
}

base::DictValue DescribeKeys(int keys) {
  keys = WithMainKey(keys);
  const std::vector<AcceleratorMapping> defaults = GetDefaultAcceleratorList();
  std::u16string owner;
  if (g_store) {
    for (const Command& command : kCommands) {
      if (std::ranges::contains(CurrentKeys(command, Changes(), defaults),
                                keys)) {
        owner = IsArabic() ? command.arabic : command.english;
        break;
      }
    }
  }
  return base::DictValue()
      .Set("keys", keys)
      .Set("text", TextOf(keys))
      .Set("problem", ProblemWith(keys, defaults))
      .Set("owner", owner);
}

void AddShortcut(std::string_view name, int keys) {
  const Command* command = FindCommand(name);
  keys = WithMainKey(keys);
  const std::vector<AcceleratorMapping> defaults = GetDefaultAcceleratorList();
  if (!g_store || !command || !ProblemWith(keys, defaults).empty()) {
    return;
  }
  ScopedDictPrefUpdate update(g_store, kShortcutsPref);
  std::vector<int> all = CurrentKeys(*command, *update, defaults);
  if (std::ranges::contains(all, keys)) {
    return;
  }
  all.push_back(keys);
  TakeKeys(keys, *update);
  SaveKeys(*command, all, defaults, *update);
}

void RemoveShortcut(std::string_view name, int keys) {
  const Command* command = FindCommand(name);
  if (!g_store || !command) {
    return;
  }
  const std::vector<AcceleratorMapping> defaults = GetDefaultAcceleratorList();
  ScopedDictPrefUpdate update(g_store, kShortcutsPref);
  std::vector<int> all = CurrentKeys(*command, *update, defaults);
  std::erase(all, WithMainKey(keys));
  SaveKeys(*command, all, defaults, *update);
}

void ResetShortcuts(std::string_view name) {
  if (!g_store) {
    return;
  }
  if (name.empty()) {
    g_store->ClearPref(kShortcutsPref);
    return;
  }
  const Command* command = FindCommand(name);
  if (!command) {
    return;
  }
  ScopedDictPrefUpdate update(g_store, kShortcutsPref);
  update->Remove(command->name);
  for (int keys : DefaultKeys(*command, GetDefaultAcceleratorList())) {
    TakeKeys(keys, *update);
  }
}

}  // namespace orbit
