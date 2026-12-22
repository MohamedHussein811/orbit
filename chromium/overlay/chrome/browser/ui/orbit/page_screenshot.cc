// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#include "chrome/browser/ui/orbit/page_screenshot.h"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <memory>
#include <optional>
#include <string_view>
#include <utility>
#include <vector>

#include "base/base64.h"
#include "base/containers/span.h"
#include "base/functional/bind.h"
#include "base/i18n/rtl.h"
#include "base/json/json_reader.h"
#include "base/json/json_writer.h"
#include "base/location.h"
#include "base/memory/scoped_refptr.h"
#include "base/memory/weak_ptr.h"
#include "base/strings/strcat.h"
#include "base/strings/string_util.h"
#include "base/strings/string_view_util.h"
#include "base/strings/stringprintf.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/sequenced_task_runner.h"
#include "base/task/thread_pool.h"
#include "base/time/time.h"
#include "base/timer/timer.h"
#include "base/uuid.h"
#include "base/values.h"
#include "components/download/public/common/download_url_parameters.h"
#include "content/public/browser/blob_handle.h"
#include "content/public/browser/browser_context.h"
#include "content/public/browser/browser_task_traits.h"
#include "content/public/browser/browser_thread.h"
#include "content/public/browser/devtools_agent_host.h"
#include "content/public/browser/devtools_agent_host_client.h"
#include "content/public/browser/download_manager.h"
#include "content/public/browser/download_request_utils.h"
#include "content/public/browser/render_widget_host_view.h"
#include "content/public/browser/web_contents.h"
#include "content/public/browser/web_contents_user_data.h"
#include "mojo/public/cpp/bindings/pending_receiver.h"
#include "mojo/public/cpp/bindings/pending_remote.h"
#include "net/traffic_annotation/network_traffic_annotation.h"
#include "services/network/public/cpp/wrapper_shared_url_loader_factory.h"
#include "services/network/public/mojom/url_loader_factory.mojom.h"
#include "storage/browser/blob/blob_url_loader_factory.h"
#include "third_party/skia/include/core/SkBitmap.h"
#include "third_party/skia/include/core/SkColor.h"
#include "ui/gfx/codec/png_codec.h"
#include "url/gurl.h"
#include "url/origin.h"

namespace orbit {

namespace {

// Pictures over 16384 pixels come out wrong on most graphics hardware, so a
// page is taken in slices of this many pixels.
constexpr int kSliceHeight = 8000;
// Longer pages are made smaller, to bound the memory a picture takes.
constexpr double kMaxPixels = 64'000'000;
constexpr base::TimeDelta kStepTimeout = base::Seconds(60);

// Goes to the top, where headers that follow the page belong, and loads the
// pictures the page keeps for later.
constexpr char kPrepare[] = R"((async () => {
  const before = [scrollX, scrollY, devicePixelRatio];
  scrollTo({ left: 0, top: 0, behavior: "instant" });
  const late = [...document.querySelectorAll('img[loading="lazy"]')]
      .filter((image) => !image.complete);
  for (const image of late) image.loading = "eager";
  await Promise.race([
    Promise.all(late.map((image) => image.decode().catch(() => {}))),
    new Promise((done) => setTimeout(done, 3000)),
  ]);
  return before;
})())";

// Draws a slice into `picture`. Returns whether that worked.
bool DrawSlice(std::string data, SkBitmap picture, int top) {
  const std::optional<std::vector<uint8_t>> png = base::Base64Decode(data);
  if (!png) {
    return false;
  }
  const SkBitmap slice = gfx::PNGCodec::Decode(*png);
  return !slice.drawsNothing() && picture.writePixels(slice.pixmap(), 0, top);
}

// A name such as "example.com 2026-12-22 19.30.05.png".
std::u16string FileName(const GURL& url) {
  base::Time::Exploded now;
  base::Time::Now().LocalExplode(&now);
  return base::UTF8ToUTF16(base::StrCat(
      {url.SchemeIsHTTPOrHTTPS() ? url.GetHost() : "Orbit",
       base::StringPrintf(" %04d-%02d-%02d %02d.%02d.%02d.png", now.year,
                          now.month, now.day_of_month, now.hour, now.minute,
                          now.second)}));
}

// Takes one picture of a page with the browser's own page inspection, then
// deletes itself.
class PageScreenshot : public content::WebContentsUserData<PageScreenshot>,
                       public content::DevToolsAgentHostClient {
 public:
  PageScreenshot(const PageScreenshot&) = delete;
  PageScreenshot& operator=(const PageScreenshot&) = delete;
  ~PageScreenshot() override { Detach(); }

  void Start(ScreenshotArea area) {
    agent_host_ = content::DevToolsAgentHost::GetOrCreateFor(&GetWebContents());
    if (!agent_host_->AttachClient(this)) {
      agent_host_.reset();
      Done();
      return;
    }
    if (area == ScreenshotArea::kVisible) {
      Send("Page.captureScreenshot", base::DictValue().Set("format", "png"),
           &PageScreenshot::OnVisibleArea);
      return;
    }
    Send("Page.createIsolatedWorld",
         base::DictValue()
             .Set("frameId", agent_host_->GetId())
             .Set("worldName", "Orbit"),
         &PageScreenshot::OnWorld);
  }

  // content::DevToolsAgentHostClient:
  void DispatchProtocolMessage(content::DevToolsAgentHost* agent_host,
                               base::span<const uint8_t> message) override {
    std::optional<base::DictValue> reply = base::JSONReader::ReadDict(
        base::as_string_view(message), base::JSON_PARSE_RFC);
    if (!reply || !next_ || reply->FindInt("id") != message_id_) {
      return;
    }
    timeout_.Stop();
    base::DictValue* const result = reply->FindDict("result");
    // Not from here: a step can detach from the host that is calling.
    base::SequencedTaskRunner::GetCurrentDefault()->PostTask(
        FROM_HERE,
        base::BindOnce(std::exchange(next_, nullptr),
                       weak_factory_.GetWeakPtr(),
                       result ? std::move(*result) : base::DictValue()));
  }

  void AgentHostClosed(content::DevToolsAgentHost* agent_host) override {
    agent_host_.reset();
    base::SequencedTaskRunner::GetCurrentDefault()->PostTask(
        FROM_HERE,
        base::BindOnce(&PageScreenshot::Done, weak_factory_.GetWeakPtr()));
  }

 private:
  friend content::WebContentsUserData<PageScreenshot>;

  // A step gets the result of the message before it, empty if that failed.
  using Step = void (PageScreenshot::*)(base::DictValue result);

  explicit PageScreenshot(content::WebContents* web_contents)
      : content::WebContentsUserData<PageScreenshot>(*web_contents) {}

  void Send(std::string_view method, base::DictValue params, Step next) {
    const std::optional<std::string> message =
        base::WriteJson(base::DictValue()
                            .Set("id", ++message_id_)
                            .Set("method", method)
                            .Set("params", std::move(params)));
    if (!agent_host_ || !message) {
      Done();
      return;
    }
    next_ = next;
    timeout_.Start(FROM_HERE, kStepTimeout, this, &PageScreenshot::Done);
    agent_host_->DispatchProtocolMessage(this, base::as_byte_span(*message));
  }

  void OnVisibleArea(base::DictValue result) {
    Detach();
    std::string* const data = result.FindString("data");
    if (!data) {
      Done();
      return;
    }
    base::ThreadPool::PostTaskAndReplyWithResult(
        FROM_HERE, {base::TaskPriority::USER_VISIBLE},
        base::BindOnce(
            [](std::string text) { return base::Base64Decode(text); },
            std::move(*data)),
        base::BindOnce(&PageScreenshot::Save, weak_factory_.GetWeakPtr()));
  }

  void OnWorld(base::DictValue result) {
    const std::optional<int> world = result.FindInt("executionContextId");
    if (!world) {
      Done();
      return;
    }
    world_ = *world;
    Send("Runtime.evaluate",
         base::DictValue()
             .Set("expression", kPrepare)
             .Set("contextId", world_)
             .Set("awaitPromise", true)
             .Set("returnByValue", true),
         &PageScreenshot::OnPrepared);
  }

  void OnPrepared(base::DictValue result) {
    const base::ListValue* const before =
        result.FindListByDottedPath("result.value");
    if (!before || before->size() != 3) {
      Done();
      return;
    }
    scroll_x_ = (*before)[0].GetIfDouble().value_or(0);
    scroll_y_ = (*before)[1].GetIfDouble().value_or(0);
    pixels_per_css_pixel_ = (*before)[2].GetIfDouble().value_or(1);
    Send("Page.getLayoutMetrics", base::DictValue(),
         &PageScreenshot::OnMetrics);
  }

  void OnMetrics(base::DictValue result) {
    const base::DictValue* const size = result.FindDict("cssContentSize");
    const content::RenderWidgetHostView* const view =
        GetWebContents().GetRenderWidgetHostView();
    const double width =
        size ? size->FindDouble("width").value_or(0) * pixels_per_css_pixel_
             : 0;
    const double height =
        size ? size->FindDouble("height").value_or(0) * pixels_per_css_pixel_
             : 0;
    if (!view || width < 1 || height < 1) {
      RestoreScroll();
      return;
    }
    scale_ = std::min(1.0, std::sqrt(kMaxPixels / (width * height)));
    pixels_per_dip_ = view->GetDeviceScaleFactor() * scale_;
    const int picture_width =
        std::max(1, static_cast<int>(std::lround(width * scale_)));
    const int picture_height =
        std::max(1, static_cast<int>(std::lround(height * scale_)));
    if (picture_.tryAllocN32Pixels(picture_width, picture_height)) {
      picture_.eraseColor(SK_ColorWHITE);
      TakeSlice();
    } else {
      RestoreScroll();
    }
  }

  void TakeSlice() {
    const int height = std::min(kSliceHeight, picture_.height() - top_);
    Send("Page.captureScreenshot",
         base::DictValue()
             .Set("format", "png")
             .Set("optimizeForSpeed", true)
             .Set("captureBeyondViewport", true)
             .Set("clip", base::DictValue()
                              .Set("x", 0)
                              .Set("y", top_ / pixels_per_dip_)
                              .Set("width", picture_.width() / pixels_per_dip_)
                              .Set("height", height / pixels_per_dip_)
                              .Set("scale", scale_)),
         &PageScreenshot::OnSlice);
  }

  void OnSlice(base::DictValue result) {
    std::string* const data = result.FindString("data");
    if (!data) {
      OnSliceDrawn(false);
      return;
    }
    base::ThreadPool::PostTaskAndReplyWithResult(
        FROM_HERE, {base::TaskPriority::USER_VISIBLE},
        base::BindOnce(&DrawSlice, std::move(*data), picture_, top_),
        base::BindOnce(&PageScreenshot::OnSliceDrawn,
                       weak_factory_.GetWeakPtr()));
  }

  void OnSliceDrawn(bool drawn) {
    top_ += kSliceHeight;
    if (drawn && top_ < picture_.height()) {
      TakeSlice();
      return;
    }
    if (!drawn) {
      picture_.reset();
    }
    RestoreScroll();
  }

  void RestoreScroll() {
    Send("Runtime.evaluate",
         base::DictValue()
             .Set("expression",
                  base::StringPrintf("scrollTo({ left: %f, top: %f, "
                                     "behavior: \"instant\" })",
                                     scroll_x_, scroll_y_))
             .Set("contextId", world_),
         &PageScreenshot::OnScrollRestored);
  }

  void OnScrollRestored(base::DictValue result) {
    Detach();
    if (picture_.drawsNothing()) {
      Done();
      return;
    }
    base::ThreadPool::PostTaskAndReplyWithResult(
        FROM_HERE, {base::TaskPriority::USER_VISIBLE},
        base::BindOnce(&gfx::PNGCodec::EncodeBGRASkBitmap,
                       std::exchange(picture_, SkBitmap()),
                       /*discard_transparency=*/true),
        base::BindOnce(&PageScreenshot::Save, weak_factory_.GetWeakPtr()));
  }

  void Save(std::optional<std::vector<uint8_t>> image) {
    if (!image || image->empty()) {
      Done();
      return;
    }
    const base::span<const uint8_t> bytes(*image);
    // The callback owns the bytes, which another thread reads until it runs.
    GetWebContents().GetBrowserContext()->CreateMemoryBackedBlob(
        bytes, "image/png",
        base::BindOnce(
            [](std::vector<uint8_t> image, base::WeakPtr<PageScreenshot> self,
               std::unique_ptr<content::BlobHandle> blob) {
              if (self) {
                self->Download(std::move(blob));
              }
            },
            std::move(*image), weak_factory_.GetWeakPtr()));
  }

  void Download(std::unique_ptr<content::BlobHandle> blob) {
    if (!blob) {
      Done();
      return;
    }
    const GURL& page = GetWebContents().GetLastCommittedURL();
    const GURL blob_url(base::StrCat(
        {"blob:",
         page.SchemeIsHTTPOrHTTPS() ? url::Origin::Create(page).Serialize()
                                    : "null",
         "/", base::Uuid::GenerateRandomV4().AsLowercaseString()}));
    mojo::PendingRemote<network::mojom::URLLoaderFactory> factory;
    content::GetIOThreadTaskRunner({})->PostTask(
        FROM_HERE,
        base::BindOnce(
            [](std::unique_ptr<content::BlobHandle> blob, const GURL& url,
               mojo::PendingReceiver<network::mojom::URLLoaderFactory>
                   receiver) {
              storage::BlobURLLoaderFactory::Create(blob->PassBlob(), url,
                                                    std::move(receiver));
            },
            std::move(blob), blob_url,
            factory.InitWithNewPipeAndPassReceiver()));

    constexpr net::NetworkTrafficAnnotationTag kTrafficAnnotation =
        net::DefineNetworkTrafficAnnotation("orbit_page_screenshot", R"(
        semantics {
          sender: "Orbit screenshots"
          description:
            "Saves a picture of the current page to the downloads folder. "
            "The picture is made and kept on the device."
          trigger: "The person chooses one of the screenshot commands."
          data: "None. Nothing is sent over the network."
          destination: LOCAL
        }
        policy {
          cookies_allowed: NO
          setting: "Runs only when the person asks for a screenshot."
          policy_exception_justification: "Not a network request."
        })");
    std::unique_ptr<download::DownloadUrlParameters> params =
        content::DownloadRequestUtils::CreateDownloadForWebContentsMainFrame(
            &GetWebContents(), blob_url, kTrafficAnnotation);
    params->set_suggested_name(FileName(page));
    GetWebContents().GetBrowserContext()->GetDownloadManager()->DownloadUrl(
        std::move(params),
        base::MakeRefCounted<network::WrapperSharedURLLoaderFactory>(
            std::move(factory)));
    Done();
  }

  void Detach() {
    timeout_.Stop();
    next_ = nullptr;
    if (const scoped_refptr<content::DevToolsAgentHost> host =
            std::exchange(agent_host_, nullptr)) {
      host->DetachClient(this);
    }
  }

  // Deletes this.
  void Done() { GetWebContents().RemoveUserData(UserDataKey()); }

  scoped_refptr<content::DevToolsAgentHost> agent_host_;
  Step next_ = nullptr;
  int message_id_ = 0;
  base::OneShotTimer timeout_;

  // The page: where Orbit's script runs, and what to put back.
  int world_ = 0;
  double scroll_x_ = 0;
  double scroll_y_ = 0;
  double pixels_per_css_pixel_ = 1;

  // The picture: its size against the page, and the rows done so far.
  double scale_ = 1;
  double pixels_per_dip_ = 1;
  SkBitmap picture_;
  int top_ = 0;

  base::WeakPtrFactory<PageScreenshot> weak_factory_{this};

  WEB_CONTENTS_USER_DATA_KEY_DECL();
};

WEB_CONTENTS_USER_DATA_KEY_IMPL(PageScreenshot);

}  // namespace

std::u16string ScreenshotLabel(ScreenshotArea area) {
  const bool arabic =
      base::StartsWith(base::i18n::GetConfiguredLocale(), "ar");
  if (area == ScreenshotArea::kVisible) {
    return arabic
               ? u"\u0644\u0642\u0637\u0629 \u0634\u0627\u0634\u0629 "
                 u"\u0644\u0644\u062c\u0632\u0621 "
                 u"\u0627\u0644\u0638\u0627\u0647\u0631"
               : u"Screenshot of visible area";
  }
  return arabic
             ? u"\u0644\u0642\u0637\u0629 \u0634\u0627\u0634\u0629 "
               u"\u0644\u0644\u0635\u0641\u062d\u0629 "
               u"\u0643\u0627\u0645\u0644\u0629"
             : u"Screenshot of full page";
}

void TakeScreenshot(content::WebContents* web_contents, ScreenshotArea area) {
  if (!web_contents || PageScreenshot::FromWebContents(web_contents)) {
    return;
  }
  PageScreenshot::CreateForWebContents(web_contents);
  PageScreenshot::FromWebContents(web_contents)->Start(area);
}

}  // namespace orbit
