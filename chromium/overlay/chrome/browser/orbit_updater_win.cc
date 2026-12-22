// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include <windows.h>

#include "base/command_line.h"
#include "base/files/file_path.h"
#include "base/files/file_util.h"
#include "base/logging.h"
#include "base/process/launch.h"
#include "base/process/process.h"
#include "base/time/time.h"
#include "base/version.h"
#include "base/win/registry.h"
#include "chrome/browser/orbit_updater_platform.h"
#include "chrome/install_static/install_util.h"

namespace orbit::updater_platform {

const char kFeedEntry[] = "windows";

// System-wide installs are updated by their administrators.
bool UpdatesThisCopy() {
  return !install_static::IsSystemInstall();
}

// Orbit's setup writes "Enabled" when the person turns automatic updates off.
LocalState ReadLocalState() {
  DWORD enabled = 1;
  base::win::RegKey key;
  if (key.Open(HKEY_CURRENT_USER, L"Software\\NovaTech\\Orbit Update",
               KEY_QUERY_VALUE) == ERROR_SUCCESS) {
    key.ReadValueDW(L"Enabled", &enabled);
  }
  return {.can_install = true, .automatic = enabled != 0};
}

// Runs the setup silently. It installs next to the running copy.
bool Install(const base::FilePath& download, const base::Version& version) {
  const base::FilePath setup =
      download.ReplaceExtension(FILE_PATH_LITERAL(".exe"));
  if (!base::Move(download, setup)) {
    base::DeleteFile(download);
    return false;
  }
  base::CommandLine command(setup);
  command.AppendArg("/VERYSILENT");
  command.AppendArg("/SUPPRESSMSGBOXES");
  command.AppendArg("/NORESTART");
  command.AppendArg("/SP-");
  base::LaunchOptions options;
  options.start_hidden = true;
  base::Process process = base::LaunchProcess(command, options);
  bool installed = false;
  int exit_code = -1;
  if (process.IsValid() &&
      process.WaitForExitWithTimeout(base::Minutes(15), &exit_code)) {
    installed = exit_code == 0;
  } else if (process.IsValid()) {
    process.Terminate(1, false);
  }
  if (!installed) {
    LOG(ERROR) << "Orbit update: setup ended with " << exit_code;
  }
  base::DeleteFile(setup);
  return installed;
}

}  // namespace orbit::updater_platform
