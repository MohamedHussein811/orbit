// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#ifndef CHROME_BROWSER_UI_ORBIT_SHORTCUTS_H_
#define CHROME_BROWSER_UI_ORBIT_SHORTCUTS_H_

#include <string_view>
#include <vector>

#include "base/values.h"
#include "chrome/browser/ui/accelerator_table.h"

class PrefRegistrySimple;
class PrefService;

namespace actions {
class ActionItem;
}

// Keyboard shortcuts people can change in Settings > System, on Windows and
// Linux. A shortcut is one number here, `keys`: a Windows key code, plus 256
// for Shift, 512 for Ctrl and 1024 for Alt.
namespace orbit {

// Local State: a dictionary from a command's name to all its shortcuts. The
// commands that are not in it have Chromium's.
inline constexpr char kShortcutsPref[] = "orbit.shortcuts";

void RegisterShortcutPrefs(PrefRegistrySimple* registry);

// Where the changes are kept. Without a store there are none.
void SetShortcutStore(PrefService* local_state);

bool HasChangedShortcuts();

// Chromium's shortcuts with the changes.
std::vector<AcceleratorMapping> GetShortcuts();

// Shows the current shortcuts on a window's buttons.
void UpdateActionShortcuts(actions::ActionItem* window_actions);

// For the settings page: [{title, commands: [{name, label, changed, shortcuts:
// [{keys, text}]}]}].
base::ListValue DescribeShortcuts();

// What pressing `keys` means as a shortcut: {keys, text, problem, owner}.
// `problem` is empty, "modifier" (Ctrl, Alt or a function key is missing) or
// "kept" (editing or the system needs it). `owner` is the label of the command
// that has it now, or empty.
base::DictValue DescribeKeys(int keys);

// Gives `keys` to a command, and takes them from the one that had them.
void AddShortcut(std::string_view command, int keys);

void RemoveShortcut(std::string_view command, int keys);

// Puts back Chromium's shortcuts of a command, or of all when it is empty.
void ResetShortcuts(std::string_view command);

}  // namespace orbit

#endif  // CHROME_BROWSER_UI_ORBIT_SHORTCUTS_H_
