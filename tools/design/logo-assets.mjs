// Orbit's artwork for the places where Chromium's files show the Chrome or Chromium logo outside
// the theme folder: the new tab icon, the web store icons, notifications, the address box list,
// DevTools and the first-run pictures. Writes the overlay files; Windows, needs Edge and ffmpeg.
//   node tools/design/logo-assets.mjs <DevTools' chromeLeft.avif>
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OVERLAY = path.join(ROOT, "chromium", "overlay");
const EDGE = path.join(process.env["ProgramFiles(x86)"], "Microsoft", "Edge", "Application", "msedge.exe");
const [frame] = process.argv.slice(2);
const BLUE = "#1f5bb9";
const DEVTOOLS = "third_party/devtools-frontend/src/front_end/Images";

const GLYPH = "M23.37 8.95A11.775 11.775 0 1 1 15.05 0.63A1.73 1.73 0 0 1 14.15 3.96A8.325 8.325 0 1 0 20.04 9.85A1.73 1.73 0 0 1 23.37 8.95ZM16.86 4.89a2.25 2.25 0 1 0 4.5 0a2.25 2.25 0 1 0 -4.5 0Z";
const PUZZLE = "M6.3 15.6A1.5 1.5 0 0 1 4.8 14.1V12.55A1.6 1.6 0 1 0 4.8 9.95V8.6A1.5 1.5 0 0 1 6.3 7.1H7.7A1.6 1.6 0 1 1 10.3 7.1H11.7A1.5 1.5 0 0 1 13.2 8.6V9.95A1.6 1.6 0 1 1 13.2 12.55V14.1A1.5 1.5 0 0 1 11.7 15.6Z";
const ICON = '<rect width="512" height="512" rx="116" fill="#0b0b0d"/><path d="M385.43 221.32A134 134 0 1 1 290.68 126.57" fill="none" stroke="#fff" stroke-width="46" stroke-linecap="round"/><circle cx="350.75" cy="161.25" r="30" fill="#fff"/>';

const svg = (width, height, body, box = `0 0 ${width} ${height}`) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${box}">${body}</svg>\n`;
const glyph = (x, y, size, color) => `<path transform="translate(${x} ${y}) scale(${size / 24})" d="${GLYPH}" fill="${color}"/>`;

const store = `<path d="M3 5h26v20a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z" fill="#e3e8f2"/><path d="M3 5h26v7H3z" fill="#cdd6e8"/><rect x="11.5" y="7" width="9" height="2.6" rx="1.3" fill="#8e9ab3"/><path transform="translate(5.6 7.3) scale(1.13)" d="${PUZZLE}" fill="${BLUE}"/>`;
const thumbnail = (label) => svg(117, 72, `<rect width="117" height="72" fill="${BLUE}"/><g stroke="#fff" stroke-opacity=".22" stroke-width=".5" fill="none"><path d="M0 14.5H117M0 36H117M0 57.5H117M13 0V72M34.5 0V72M56 0V72"/><circle cx="34.5" cy="36" r="30"/></g>${glyph(12.5, 13, 45, "#fff")}<path transform="translate(29 28.5) scale(.62)" d="M0 1.5a3 3 0 0 1 4.5-2.6l18 11.5a3 3 0 0 1 0 5.2l-18 11.5a3 3 0 0 1-4.5-2.6z" fill="#fff"/>${label ? `<rect x="80" y="11" width="29" height="15" rx="3.5" fill="#ecf3fe"/><text x="94.5" y="22" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="700" font-size="10" fill="${BLUE}">${label}</text>` : ""}`);

/** Android's sign-in animation: Orbit's ring with its satellite going around once a second. */
function spinner() {
  const still = (k) => ({ a: 0, k });
  const color = still([0.122, 0.357, 0.725, 1]);
  const place = { ty: "tr", p: still([0, 0]), a: still([0, 0]), s: still([100, 100]), r: still(0), o: still(100) };
  const turn = { a: 1, k: [{ t: 0, s: [0], i: { x: [0.833], y: [0.833] }, o: { x: [0.167], y: [0.167] } }, { t: 30, s: [360] }] };
  const ring = { ty: "gr", it: [{ ty: "el", d: 1, p: still([0, 0]), s: still([94, 94]) }, { ty: "tm", s: still(20), e: still(100), o: still(0), m: 1 }, { ty: "st", c: color, o: still(100), w: still(16), lc: 2, lj: 2 }, place] };
  const satellite = { ty: "gr", it: [{ ty: "el", d: 1, p: still([33.2, -33.2]), s: still([21, 21]) }, { ty: "fl", c: color, o: still(100), r: 1 }, place] };
  return { v: "5.12.2", fr: 30, ip: 0, op: 30, w: 180, h: 180, nm: "orbit", ddd: 0, assets: [], layers: [{ ddd: 0, ind: 1, ty: 4, nm: "mark", sr: 1, ks: { o: still(100), r: turn, p: still([90, 90, 0]), a: still([0, 0, 0]), s: still([100, 100, 100]) }, ao: 0, shapes: [satellite, ring], ip: 0, op: 30, st: 0, bm: 0 }], markers: [] };
}

const files = {
  [`${DEVTOOLS}/src/devtools.svg`]: svg(20, 21, `<circle cx="10" cy="10.17" r="10" fill="${BLUE}"/>${glyph(4, 4.17, 12, "#fff")}`),
  [`${DEVTOOLS}/src/whatsnew.svg`]: thumbnail("new"),
  [`${DEVTOOLS}/src/devtools-thumbnail.svg`]: thumbnail(""),
  [`${DEVTOOLS}/src/devtools-tips.svg`]: thumbnail("tips"),
  ...Object.fromEntries(["ai-explorer", "code-whisperer", "devtools-user", "dom-detective", "speedster"].map((name) => [`${DEVTOOLS}/src/${name}-badge.svg`, svg(600, 600, `<circle cx="300" cy="300" r="240" fill="${BLUE}" stroke="#fff" stroke-width="16"/>${glyph(170, 170, 260, "#fff")}`)])),
  "components/browser_ui/styles/android/java/res_chromium/raw/signin_spin.json": JSON.stringify(spinner()) + "\n",
  "ui/webui/resources/cr_components/searchbox/icons/chrome_product_cr23.svg": svg(16, 16, `<path d="${GLYPH}"/>`, "-2 -2 28 28"),
  "ui/webui/resources/cr_components/searchbox/icons/chrome_product_cr23_old.svg": svg(16, 16, `<path d="${GLYPH}"/>`, "-2 -2 28 28"),
  "chrome/browser/resources/side_panel/customize_chrome/icons/chrome_web_store.svg": svg(32, 32, store),
  "chrome/browser/glic/resources/glic_profile_logo.svg": svg(114, 58, `<svg x="28" width="58" height="58" viewBox="0 0 512 512">${ICON}</svg>`),
  "chrome/browser/resources/default_browser/default_browser_modal/settings_illustration.svg": svg(478, 178, `<rect y="6" width="468" height="172" fill="#f3f3f3"/><g stroke="#5f6368" fill="none"><path d="M371.5 18.5h8M445 14.5l8 8m0-8l-8 8"/><rect x="409.5" y="14.5" width="8" height="8" rx="1"/></g><g font-family="'Segoe UI', system-ui, sans-serif" fill="#1f1f1f"><text x="18" y="73" font-size="24" fill="#5f6368">Apps  ›  Default apps  ›  <tspan fill="#1f1f1f" font-weight="600">Orbit</tspan></text><rect x="18.5" y="95.500" width="430" height="55" rx="4" fill="#fff" stroke="#e3e3e3"/><text x="31" y="128" font-size="11.500">Make Orbit your default browser</text><rect x="361" y="110" width="74" height="26" rx="5" fill="#fff" stroke="#1f5bb9"/><text x="398" y="127" text-anchor="middle" font-size="11.500">Set default</text></g><path d="M436 122l20 8-8.500 3 8 8-4 4-8-8-3 8.500z" fill="#1f5bb9" stroke="#e6eefc" stroke-width="2"/>`),
};
for (const [name, text] of Object.entries(files)) write(name, text);
const icon = `// Orbit's mark, generated by tools/design/logo-assets.mjs.\n`;
write("ui/message_center/vector_icons/chrome_product.icon", icon + fs.readFileSync(path.join(OVERLAY, "components/omnibox/browser/vector_icons/chrome_product.icon"), "utf8").split("\n").slice(1).join("\n"));

function write(name, data) {
  const target = path.join(OVERLAY, name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, data);
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-logos-"));
const theme = "chrome/app/theme";
const showcase = `<svg width="800" height="800" viewBox="0 0 800 800"><defs><linearGradient id="a" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#12233f"/><stop offset=".55" stop-color="#1f5bb9"/><stop offset="1" stop-color="#7cacf8"/></linearGradient></defs><rect width="800" height="800" fill="url(#a)"/><g fill="none" stroke="#fff" stroke-opacity=".14" stroke-width="2"><circle cx="400" cy="596" r="230"/><circle cx="400" cy="596" r="340"/><circle cx="400" cy="596" r="460"/></g><circle cx="640" cy="352" r="16" fill="#fff" fill-opacity=".55"/><circle cx="166" cy="198" r="10" fill="#fff" fill-opacity=".4"/><rect x="236" y="446" width="328" height="328" rx="32" fill="#fff" fill-opacity=".2"/><svg x="280" y="476" width="240" height="240" viewBox="0 0 512 512">${ICON}</svg><rect x="372" y="744" width="56" height="28" rx="14" fill="#fff" fill-opacity=".5"/></svg>`;
const tab = `<img src="${pathToFileURL(path.join(work, "frame.png"))}"><div style="position:absolute;left:89px;top:16px;width:18px;height:18px;background:linear-gradient(#ececec,#e9e9e9)"></div><svg style="position:absolute;left:91px;top:18px" width="14" height="14" viewBox="0 0 24 24"><path d="${GLYPH}" fill="#4d4d4d"/></svg>`;
const sheet = [
  [`${theme}/default_100_percent/common/favicon_ntp.png`, 16, 16, svg(16, 16, glyph(1, 1, 14, "#3c4043"))],
  [`${theme}/default_200_percent/common/favicon_ntp.png`, 32, 32, svg(32, 32, glyph(2, 2, 28, "#3c4043"))],
  ...[[100, "", 256], [100, "_16", 16], [100, "_32", 32], [200, "", 512], [200, "_16", 32], [200, "_32", 64]].map(([scale, suffix, size]) => [`${theme}/default_${scale}_percent/chromium/webstore_icon${suffix}.png`, size, size, svg(size, size, store, "0 0 32 32")]),
  ["chrome/browser/resources/intro/images/refresh_showcase_illustration_chromium.png", 800, 800, showcase],
  [`${DEVTOOLS}/chromeLeft.avif`, 316, 73, tab],
];
const ffmpeg = (...args) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]);
ffmpeg("-i", frame, path.join(work, "frame.png"));
let y = 0;
const placed = sheet.map(([name, width, height, body]) => ({ name, width, height, body, y: (y += height + 8) - height - 8 }));
const page = path.join(work, "page.html");
fs.writeFileSync(page, `<!doctype html><body style="margin:0">${placed.map((item) => `<div style="position:absolute;overflow:hidden;left:0;top:${item.y}px;width:${item.width}px;height:${item.height}px;line-height:0">${item.body}</div>`).join("")}</body>`);
const shot = path.join(work, "sheet.png");
execFileSync(EDGE, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", `--user-data-dir=${path.join(work, "profile")}`, "--force-device-scale-factor=1", "--default-background-color=00000000", `--window-size=800,${y}`, `--screenshot=${shot}`, String(pathToFileURL(page))], { stdio: "ignore" });
for (const item of placed) {
  const file = path.join(work, path.basename(item.name));
  const crop = `crop=${item.width}:${item.height}:0:${item.y}`;
  if (file.endsWith(".avif")) ffmpeg("-i", shot, "-vf", `${crop},format=yuv444p`, "-frames:v", "1", "-c:v", "libaom-av1", "-still-picture", "1", "-crf", "18", file);
  else ffmpeg("-i", shot, "-vf", crop, "-frames:v", "1", "-pix_fmt", "rgba", file);
  write(item.name, fs.readFileSync(file));
}
fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log(`${Object.keys(files).length + 1 + placed.length} files written`);
