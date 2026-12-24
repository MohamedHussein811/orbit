// Tries a new version of the built-in extension in a released Orbit for Linux: the pages it must
// open and block, and the update from the version that release carries. A local server stands in
// for GitHub, so the check can run before the update is published; with LIVE=1 the update comes
// from GitHub.
//   node tools/chromium/check-extension-update.mjs <Orbit folder> <new .crx> <new version> <update feed>
import { spawn } from "node:child_process";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { Cdp } from "./lib/cdp.mjs";

const [folder, crx, version, feed] = process.argv.slice(2);
const FEED_PATH = "/MohamedHussein811/orbit/releases/latest/download/orbit-extension-updates.xml";
const OPENS = ["ads.google.com", "ads.tiktok.com", "ads.microsoft.com", "ads.x.com", "ads.pinterest.com", "discord.gift"];
const BLOCKED = ["discord-nitro.gift"];
const PORT = 9444;

const shipped = path.join(folder, "resources", "orbit_extensions");
const info = fs.readdirSync(shipped).find((name) => name.endsWith(".json"));
const id = info.replace(/\.json$/, "");
const oldVersion = JSON.parse(fs.readFileSync(path.join(shipped, info), "utf8")).external_version;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const failures = [];
function expect(name, actual, wanted) {
  const ok = JSON.stringify(actual) === JSON.stringify(wanted);
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (wanted ${JSON.stringify(wanted)})`}`);
  if (!ok) failures.push(name);
}

async function withOrbit(profile, flags, run) {
  const child = spawn(
    path.join(folder, "chrome"),
    ["--headless", `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, "--no-first-run", "--no-default-browser-check", "--password-store=basic", ...flags, "about:blank"],
    { stdio: "ignore" },
  );
  const exited = new Promise((resolve) => child.once("exit", resolve));
  const cdp = await Cdp.connect(PORT, 60000);
  try {
    await run(cdp);
  } finally {
    await cdp.send("Browser.close").catch(() => {});
    if ((await Promise.race([exited, sleep(10000).then(() => "late")])) === "late") child.kill("SIGKILL");
  }
}

async function extensionPage(cdp) {
  for (let i = 0; i < 40; i++) {
    const page = await cdp.newPage();
    const { errorText } = await page.goto(`chrome-extension://${id}/privacy/privacy.html`, { timeoutMs: 5000 });
    if (!errorText && (await page.eval("Boolean(globalThis.chrome?.runtime?.getManifest)"))) return page;
    await page.close();
    await sleep(500);
  }
  throw new Error("the built-in extension's page did not open");
}

const runningVersion = async (cdp) => {
  const page = await extensionPage(cdp);
  const found = await page.eval("chrome.runtime.getManifest().version");
  await page.close();
  return found;
};

async function waitForVersion(cdp, wanted) {
  let found;
  for (let i = 0; i < 30; i++) {
    found = await runningVersion(cdp).catch((error) => error.message);
    if (found === wanted) break;
    await sleep(1000);
  }
  return found;
}

const isBlocked = async (cdp, host) => {
  const page = await cdp.newPage();
  const { errorText } = await page.goto(`https://${host}/`, { timeoutMs: 15000, settleMs: 0 });
  await page.close();
  console.log(`     https://${host}/ -> ${errorText ?? "opened"}`);
  return errorText === "net::ERR_BLOCKED_BY_CLIENT";
};

const blockedOf = async (cdp, hosts) => {
  const results = await Promise.all(hosts.map((host) => isBlocked(cdp, host)));
  return hosts.filter((_, i) => results[i]);
};

const requests = [];
const server = https.createServer({ key: fs.readFileSync(process.env.TEST_KEY), cert: fs.readFileSync(process.env.TEST_CERT) }, (request, response) => {
  const { pathname } = new URL(request.url, "https://github.com");
  requests.push(pathname);
  const file = pathname === FEED_PATH ? feed : pathname.endsWith(".crx") ? crx : null;
  if (!file) return response.writeHead(404).end();
  response.writeHead(200, { "content-type": file === crx ? "application/x-chrome-extension" : "text/xml" });
  fs.createReadStream(file).pipe(response);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const standIn = process.env.LIVE ? [] : [`--host-resolver-rules=MAP github.com 127.0.0.1:${server.address().port}`, "--ignore-certificate-errors"];

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-extension-"));
try {
  await withOrbit(profile, standIn, async (cdp) => {
    expect("version the release carries", await waitForVersion(cdp, oldVersion), oldVersion);
    expect("pages that version blocks", await blockedOf(cdp, [...OPENS, ...BLOCKED]), [...OPENS, ...BLOCKED]);
    const page = await extensionPage(cdp);
    const answer = await page.eval("chrome.runtime.requestUpdateCheck()").catch((error) => error.message);
    console.log(`     update check: ${JSON.stringify(answer)}; requests: ${JSON.stringify(requests)}`);
    expect("version after the update", await waitForVersion(cdp, version), version);
  });
  await withOrbit(profile, standIn, async (cdp) => {
    expect("version after a restart", await waitForVersion(cdp, version), version);
    expect("pages the new version blocks", await blockedOf(cdp, [...OPENS, ...BLOCKED]), BLOCKED);
    const page = await extensionPage(cdp);
    const rules = await page.eval("chrome.declarativeNetRequest.getEnabledRulesets()");
    expect("rule sets on", rules.sort(), ["ads", "threats", "trackers"]);
  });
} finally {
  server.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
if (failures.length) {
  console.error(`${failures.length} failed: ${failures.join(", ")}`);
  process.exit(1);
}
console.log("the extension update works");
process.exit(0);
