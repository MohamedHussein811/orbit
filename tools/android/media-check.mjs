// Plays H.264 + AAC test media in Orbit on a device over DevTools: an MP4 file, the same streams
// through Media Source (as hls.js-based players such as JW Player do) and an HLS playlist. Each must
// play 2 seconds with decoded video frames and audio.
// Serves the folder made by media-files.sh on 127.0.0.1:<media port>, forwards it to the device with
// adb reverse and opens it in the app with an intent.
// Usage: node media-check.mjs <DevTools port> <media folder> <media port> <package>
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const [port, mediaFolder, mediaPort, appPackage] = process.argv.slice(2);
const folder = path.resolve(mediaFolder);
setTimeout(() => {
  console.log("media check failed: no answer within 5 minutes");
  process.exit(1);
}, 300000).unref();
const base = `http://127.0.0.1:${mediaPort}`;
const mime = {
  ".html": "text/html",
  ".mp4": "video/mp4",
  ".m3u8": "application/vnd.apple.mpegurl",
  ".ts": "video/mp2t",
};
const server = http.createServer((request, response) => {
  const file = path.join(folder, path.normalize(decodeURIComponent(request.url.split("?")[0])));
  if (!file.startsWith(folder) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { "Content-Type": mime[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(response);
});
await new Promise((resolve) => server.listen(Number(mediaPort), "127.0.0.1", resolve));

const page = `${base}/index.html?${Date.now()}`;
execFileSync("adb", ["reverse", `tcp:${mediaPort}`, `tcp:${mediaPort}`]);
execFileSync("adb", ["shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", page,
  "-n", `${appPackage}/com.google.android.apps.chrome.Main`]);
let target;
for (let second = 0; second < 60 && !target; second += 2) {
  await new Promise((r) => setTimeout(r, 2000));
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) })
    .catch(() => ({ json: () => [] }))).json();
  target = list.find((t) => t.type === "page" && t.url === page);
}
if (!target) {
  console.log(`media check failed: ${page} did not open within 60 seconds`);
  process.exit(1);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve);
  ws.addEventListener("error", reject);
});
let nextId = 0;
const pending = new Map();
ws.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  pending.get(message.id)?.(message);
  pending.delete(message.id);
});
const send = (method, params) =>
  new Promise((resolve) => {
    const id = ++nextId;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });

const test = async (base) => {
  const types = [
    'video/mp4; codecs="avc1.4d401e, mp4a.40.2"',
    "application/vnd.apple.mpegurl",
  ];
  const video = document.createElement("video");
  const support = {
    canPlayType: Object.fromEntries(types.map((t) => [t, video.canPlayType(t)])),
    mse: MediaSource.isTypeSupported(types[0]),
  };

  const play = (name, attach) =>
    new Promise((resolve) => {
      const v = document.createElement("video");
      v.muted = true;
      v.playsInline = true;
      document.body.append(v);
      const result = (ok, error) => {
        clearInterval(poll);
        clearTimeout(timer);
        resolve({
          name,
          ok,
          error,
          currentTime: v.currentTime,
          size: `${v.videoWidth}x${v.videoHeight}`,
          videoFrames: v.webkitDecodedFrameCount,
          audioBytes: v.webkitAudioDecodedByteCount,
        });
        v.remove();
      };
      v.addEventListener("error", () => result(false, `${v.error.code} ${v.error.message}`));
      const poll = setInterval(() => {
        if (v.currentTime >= 2 && v.webkitDecodedFrameCount > 0 && v.webkitAudioDecodedByteCount > 0) {
          result(true);
        }
      }, 250);
      const timer = setTimeout(() => result(false, "did not play 2 seconds within 60 seconds"), 60000);
      Promise.resolve(attach(v))
        .then(() => v.play())
        .catch((e) => result(false, String(e)));
    });

  const results = [];
  results.push(await play("mp4 file", (v) => { v.src = `${base}/plain.mp4`; }));
  results.push(
    await play("media source", async (v) => {
      const data = await (await fetch(`${base}/frag.mp4`)).arrayBuffer();
      const source = new MediaSource();
      v.src = URL.createObjectURL(source);
      await new Promise((r) => source.addEventListener("sourceopen", r, { once: true }));
      const buffer = source.addSourceBuffer(types[0]);
      buffer.appendBuffer(data);
      await new Promise((r, j) => {
        buffer.addEventListener("updateend", r, { once: true });
        buffer.addEventListener("error", () => j(new Error("appendBuffer failed")), { once: true });
      });
      source.endOfStream();
    }),
  );
  results.push(await play("hls", (v) => { v.src = `${base}/hls/index.m3u8`; }));
  return { support, results };
};

let report;
for (let attempt = 0; attempt < 30 && !report; attempt++) {
  const ready = await send("Runtime.evaluate", { expression: "document.readyState", returnByValue: true });
  if (ready.result?.result?.value === "complete") {
    const answer = await send("Runtime.evaluate", {
      expression: `(${test})(${JSON.stringify(base)})`,
      returnByValue: true,
      awaitPromise: true,
    });
    report = answer.result?.result?.value ?? answer;
  } else {
    await new Promise((r) => setTimeout(r, 2000));
  }
}
console.log(JSON.stringify(report, null, 1));
ws.close();
await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {});
const ok = report?.results?.length === 3 && report.results.every((r) => r.ok);
console.log(ok ? "H.264 and AAC play: MP4 file, Media Source and HLS" : "media check failed");
process.exitCode = ok ? 0 : 1;
server.closeAllConnections();
server.close();
