// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "chrome/browser/orbit_updater.h"

#include <algorithm>
#include <array>
#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "base/base64.h"
#include "base/command_line.h"
#include "base/files/file.h"
#include "base/files/file_path.h"
#include "base/files/file_util.h"
#include "base/functional/bind.h"
#include "base/json/json_reader.h"
#include "base/logging.h"
#include "base/memory/weak_ptr.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_util.h"
#include "base/system/sys_info.h"
#include "base/task/thread_pool.h"
#include "base/time/time.h"
#include "base/timer/timer.h"
#include "base/version.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/orbit_updater_platform.h"
#include "chrome/browser/ui/webui/help/orbit_update_check.h"
#include "chrome/browser/upgrade_detector/get_installed_version.h"
#include "chrome/common/chrome_switches.h"
#include "components/version_info/version_info.h"
#include "crypto/hash.h"
#include "crypto/keypair.h"
#include "crypto/sign.h"
#include "net/base/load_flags.h"
#include "net/traffic_annotation/network_traffic_annotation.h"
#include "services/network/public/cpp/resource_request.h"
#include "services/network/public/cpp/shared_url_loader_factory.h"
#include "services/network/public/cpp/simple_url_loader.h"
#include "services/network/public/mojom/fetch_api.mojom-shared.h"
#include "url/gurl.h"

namespace orbit {

namespace {

constexpr char kFeedUrl[] =
    "https://github.com/MohamedHussein811/orbit/releases/latest/download/"
    "orbit-update.json";
constexpr char kSignatureUrl[] =
    "https://github.com/MohamedHussein811/orbit/releases/latest/download/"
    "orbit-update.json.sig";
constexpr char kDownloadPrefix[] =
    "https://github.com/MohamedHussein811/orbit/releases/download/";

// Orbit's release signing key (Ed25519, public part).
constexpr std::array<uint8_t, 32> kUpdateKey = {
    0x85, 0x81, 0xbd, 0x23, 0xb9, 0x95, 0x8c, 0xc5,
    0xaf, 0xdf, 0x86, 0x22, 0x4e, 0xc4, 0xa1, 0x8b,
    0xe3, 0x2c, 0x30, 0xc8, 0x05, 0x9b, 0x7d, 0xba,
    0xa3, 0x08, 0x09, 0x59, 0xf6, 0xc8, 0xc5, 0xd5,
};

constexpr base::TimeDelta kFirstCheck = base::Minutes(4);
constexpr base::TimeDelta kCheckPeriod = base::Hours(5);
constexpr base::TimeDelta kRetryPeriod = base::Hours(1);
// After a download that did not install, so it is not fetched again and again.
constexpr base::TimeDelta kInstallRetryPeriod = base::Days(1);
constexpr size_t kMaxFeedSize = 64 * 1024;
constexpr size_t kMaxSignatureSize = 1024;
constexpr int64_t kMaxSetupSize = 1024LL * 1024 * 1024;

constexpr net::NetworkTrafficAnnotationTag kTrafficAnnotation =
    net::DefineNetworkTrafficAnnotation("orbit_updater", R"(
      semantics {
        sender: "Orbit updater"
        description:
          "Checks Orbit's release feed on GitHub for a newer version and "
          "downloads it."
        trigger: "A few minutes after start, then every few hours."
        data: "None. The request carries no cookies or identifiers."
        destination: OTHER
        destination_other: "GitHub Releases of the Orbit project."
      }
      policy {
        cookies_allowed: NO
        setting:
          "Turned off in Orbit's setup on Windows, and with the "
          "OrbitAutomaticUpdates user default on macOS."
        policy_exception_justification: "Not implemented."
      })");

struct Offer {
  base::Version version;
  // The oldest system the version runs on; not valid when the feed names none.
  base::Version minimum_system;
  GURL url;
  std::string sha256;
  int64_t size = 0;
};

std::optional<Offer> ParseOffer(std::string_view feed) {
  auto dict = base::JSONReader::ReadDict(feed, base::JSON_PARSE_RFC);
  if (!dict) {
    return std::nullopt;
  }
  const std::string* version = dict->FindString("version");
  const auto* entry = dict->FindDict(updater_platform::kFeedEntry);
  if (!version || !entry) {
    return std::nullopt;
  }
  const std::string* url = entry->FindString("url");
  const std::string* sha256 = entry->FindString("sha256");
  std::optional<double> size = entry->FindDouble("size");
  if (!url || !sha256 || !size) {
    return std::nullopt;
  }
  Offer offer;
  offer.version = base::Version(*version);
  offer.url = GURL(*url);
  offer.sha256 = base::ToLowerASCII(*sha256);
  offer.size = static_cast<int64_t>(*size);
  if (const std::string* system = entry->FindString("minimumSystemVersion")) {
    offer.minimum_system = base::Version(*system);
    if (!offer.minimum_system.IsValid()) {
      return std::nullopt;
    }
  }
  if (!offer.version.IsValid() || !offer.url.is_valid() ||
      !base::StartsWith(offer.url.spec(), kDownloadPrefix) ||
      offer.sha256.size() != 64 || offer.size <= 0 ||
      offer.size > kMaxSetupSize) {
    return std::nullopt;
  }
  return offer;
}

bool SignatureMatches(std::string_view feed, std::string_view signature_text) {
  std::optional<std::vector<uint8_t>> signature = base::Base64Decode(
      base::TrimWhitespaceASCII(signature_text, base::TRIM_ALL));
  if (!signature || signature->size() != 64) {
    return false;
  }
  crypto::keypair::PublicKey key =
      crypto::keypair::PublicKey::FromEd25519PublicKey(kUpdateKey);
  return crypto::sign::Verify(crypto::sign::ED25519, key,
                              base::as_byte_span(feed), *signature);
}

// Runs on a thread pool sequence that may block. Checks the download and installs it.
bool CheckAndInstall(base::FilePath download, std::string sha256, int64_t size,
                     base::Version version) {
  {
    base::File file(download, base::File::FLAG_OPEN | base::File::FLAG_READ);
    std::array<uint8_t, crypto::hash::kSha256Size> digest;
    if (!file.IsValid() || file.GetLength() != size ||
        !crypto::hash::HashFile(crypto::hash::kSha256, &file, digest) ||
        base::HexEncodeLower(digest) != sha256) {
      LOG(ERROR) << "Orbit update: the download does not match the feed";
      base::DeleteFile(download);
      return false;
    }
  }
  return updater_platform::Install(download, version);
}

class Updater {
 public:
  Updater() = default;
  Updater(const Updater&) = delete;
  Updater& operator=(const Updater&) = delete;
  ~Updater() = default;

  void Start() { Schedule(kFirstCheck); }

  // A check asked for by the About page: joins the running one, or starts one now.
  void CheckNow(UpdateCheckCallback callback) {
    if (busy_) {
      callback.Run(status_, progress_, 0);
      watchers_.push_back(std::move(callback));
      return;
    }
    watchers_.push_back(std::move(callback));
    manual_ = true;
    timer_.Stop();
    Check();
  }

 private:
  void Schedule(base::TimeDelta delay) {
    timer_.Start(FROM_HERE, delay,
                 base::BindOnce(&Updater::Check, weak_factory_.GetWeakPtr()));
  }

  void Report(UpdateCheckStatus status, int progress) {
    status_ = status;
    progress_ = progress;
    for (const UpdateCheckCallback& watcher : watchers_) {
      watcher.Run(status, progress, 0);
    }
  }

  // Ends a check: tells the About page how it went and plans the next one.
  void Finish(UpdateCheckStatus status, int error,
              std::optional<base::TimeDelta> next) {
    loader_.reset();
    std::vector<UpdateCheckCallback> watchers = std::move(watchers_);
    watchers_.clear();
    busy_ = false;
    manual_ = false;
    status_ = UpdateCheckStatus::kChecking;
    progress_ = 0;
    if (next) {
      Schedule(*next);
    }
    for (const UpdateCheckCallback& watcher : watchers) {
      watcher.Run(status, 0, error);
    }
  }

  void Check() {
    busy_ = true;
    Report(UpdateCheckStatus::kChecking, 0);
    base::ThreadPool::PostTaskAndReplyWithResult(
        FROM_HERE, {base::MayBlock(), base::TaskPriority::USER_VISIBLE},
        base::BindOnce(&updater_platform::ReadLocalState),
        base::BindOnce(&Updater::OnLocalState, weak_factory_.GetWeakPtr()));
  }

  void OnLocalState(updater_platform::LocalState state) {
    if (!state.can_install || (!state.automatic && !manual_)) {
      Finish(UpdateCheckStatus::kUnavailable, 0, kCheckPeriod);
      return;
    }
    GetInstalledVersion(base::BindOnce(&Updater::OnInstalledVersion,
                                       weak_factory_.GetWeakPtr()));
  }

  void OnInstalledVersion(InstalledAndCriticalVersion versions) {
    // Only an installed copy updates itself; a build run from its own folder does not.
    if (!versions.installed_version.IsValid()) {
      Finish(UpdateCheckStatus::kUnavailable, 0, std::nullopt);
      return;
    }
    installed_ = std::move(versions.installed_version);
    loader_ = Load(GURL(kFeedUrl));
    loader_->DownloadToString(
        g_browser_process->shared_url_loader_factory().get(),
        base::BindOnce(&Updater::OnFeed, weak_factory_.GetWeakPtr()),
        kMaxFeedSize);
  }

  void OnFeed(std::optional<std::string> feed) {
    if (!feed) {
      Finish(UpdateCheckStatus::kFailed, 1, kRetryPeriod);
      return;
    }
    loader_ = Load(GURL(kSignatureUrl));
    loader_->DownloadToString(
        g_browser_process->shared_url_loader_factory().get(),
        base::BindOnce(&Updater::OnSignature, weak_factory_.GetWeakPtr(),
                       std::move(*feed)),
        kMaxSignatureSize);
  }

  void OnSignature(std::string feed, std::optional<std::string> signature) {
    loader_.reset();
    if (!signature) {
      Finish(UpdateCheckStatus::kFailed, 1, kRetryPeriod);
      return;
    }
    if (!SignatureMatches(feed, *signature)) {
      LOG(ERROR) << "Orbit update: the feed signature does not match";
      Finish(UpdateCheckStatus::kFailed, 2, kCheckPeriod);
      return;
    }
    std::optional<Offer> offer = ParseOffer(feed);
    if (!offer) {
      Finish(UpdateCheckStatus::kFailed, 3, kCheckPeriod);
      return;
    }
    const base::Version& running = version_info::GetVersion();
    if (offer->version.CompareTo(running) <= 0 ||
        offer->version.CompareTo(installed_) <= 0) {
      // A newer copy already installed next to the running one waits for a relaunch.
      Finish(installed_.CompareTo(running) > 0 ? UpdateCheckStatus::kInstalled
                                               : UpdateCheckStatus::kUpToDate,
             0, kCheckPeriod);
      return;
    }
    if (offer->minimum_system.IsValid()) {
      const base::Version system(base::SysInfo::OperatingSystemVersion());
      if (system.IsValid() && system.CompareTo(offer->minimum_system) < 0) {
        Finish(UpdateCheckStatus::kUnavailable, 0, kCheckPeriod);
        return;
      }
    }
    const int64_t max_size = offer->size + 1;
    Report(UpdateCheckStatus::kDownloading, 0);
    loader_ = Load(offer->url);
    loader_->SetOnDownloadProgressCallback(base::BindRepeating(
        &Updater::OnProgress, weak_factory_.GetWeakPtr(), offer->size));
    loader_->DownloadToTempFile(
        g_browser_process->shared_url_loader_factory().get(),
        base::BindOnce(&Updater::OnDownloaded, weak_factory_.GetWeakPtr(),
                       std::move(*offer)),
        max_size);
  }

  void OnProgress(int64_t size, uint64_t current) {
    const int percent = static_cast<int>(
        std::clamp<int64_t>(static_cast<int64_t>(current) * 100 / size, 0, 99));
    if (percent != progress_) {
      Report(UpdateCheckStatus::kDownloading, percent);
    }
  }

  void OnDownloaded(Offer offer, base::FilePath download) {
    loader_.reset();
    if (download.empty()) {
      Finish(UpdateCheckStatus::kFailed, 4, kRetryPeriod);
      return;
    }
    base::ThreadPool::PostTaskAndReplyWithResult(
        FROM_HERE,
        {base::MayBlock(), base::WithBaseSyncPrimitives(),
         base::TaskPriority::BEST_EFFORT,
         base::TaskShutdownBehavior::CONTINUE_ON_SHUTDOWN},
        base::BindOnce(&CheckAndInstall, std::move(download),
                       std::move(offer.sha256), offer.size,
                       std::move(offer.version)),
        base::BindOnce(&Updater::OnInstalled, weak_factory_.GetWeakPtr()));
  }

  void OnInstalled(bool installed) {
    if (installed) {
      Finish(UpdateCheckStatus::kInstalled, 0, kCheckPeriod);
    } else {
      Finish(UpdateCheckStatus::kFailed, 5, kInstallRetryPeriod);
    }
  }

  static std::unique_ptr<network::SimpleURLLoader> Load(const GURL& url) {
    auto request = std::make_unique<network::ResourceRequest>();
    request->url = url;
    request->method = "GET";
    request->credentials_mode = network::mojom::CredentialsMode::kOmit;
    request->load_flags = net::LOAD_DISABLE_CACHE;
    auto loader =
        network::SimpleURLLoader::Create(std::move(request), kTrafficAnnotation);
    loader->SetRetryOptions(
        2, network::SimpleURLLoader::RETRY_ON_5XX |
               network::SimpleURLLoader::RETRY_ON_NETWORK_CHANGE);
    loader->SetTimeoutDuration(base::Minutes(30));
    return loader;
  }

  base::OneShotTimer timer_;
  base::Version installed_;
  std::unique_ptr<network::SimpleURLLoader> loader_;
  std::vector<UpdateCheckCallback> watchers_;
  bool busy_ = false;
  bool manual_ = false;
  UpdateCheckStatus status_ = UpdateCheckStatus::kChecking;
  int progress_ = 0;
  base::WeakPtrFactory<Updater> weak_factory_{this};
};

Updater* g_updater = nullptr;

void CheckNowForAboutPage(UpdateCheckCallback callback) {
  if (g_updater) {
    g_updater->CheckNow(std::move(callback));
  } else {
    callback.Run(UpdateCheckStatus::kUnavailable, 0, 0);
  }
}

}  // namespace

void StartUpdater() {
  if (g_updater ||
      base::CommandLine::ForCurrentProcess()->HasSwitch(
          switches::kDisableBackgroundNetworking) ||
      !updater_platform::UpdatesThisCopy()) {
    return;
  }
  g_updater = new Updater();
  SetUpdateCheckFunction(&CheckNowForAboutPage);
  g_updater->Start();
}

void StopUpdater() {
  SetUpdateCheckFunction(nullptr);
  delete g_updater;
  g_updater = nullptr;
}

}  // namespace orbit
