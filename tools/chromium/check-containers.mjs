// Checks Orbit's containers in a built browser: cookies and site data stay apart, links stay inside,
// tabs come back after a restart, and deleting works. Uses a new profile in a temporary folder.
//   node tools/chromium/check-containers.mjs <browser> <extension id> [extra browser flags...]
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Cdp } from "./lib/cdp.mjs";

const [browser, extensionId, ...extraFlags] = process.argv.slice(2);
if (!browser || !extensionId) {
  console.error("usage: check-containers.mjs <browser> <extension id> [extra browser flags...]");
  process.exit(2);
}

const port = 9334;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-containers-"));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const failures = [];
function expect(name, actual, wanted) {
  const ok = JSON.stringify(actual) === JSON.stringify(wanted);
  console.log(`${ok ? "ok  " : "FAIL"} containers, ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (wanted ${JSON.stringify(wanted)})`}`);
  if (!ok) failures.push(name);
}

/** Asks until the answer is the wanted one, or the time is up. Returns the last answer. */
async function settle(ask, wanted, seconds = 20) {
  let answer;
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(500)) {
    answer = await ask().catch((error) => `error: ${error.message}`);
    if (JSON.stringify(answer) === JSON.stringify(wanted)) break;
  }
  return answer;
}

let child;
let cdp;
/** Orbit reopens the last tabs in normal windows only, so every start after the first has a window. */
async function start({ window = true } = {}) {
  const flags = [...(window ? [] : ["--headless"]), `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "--no-first-run", "--no-default-browser-check", ...extraFlags];
  child = spawn(browser, flags, { stdio: "ignore" });
  cdp = await Cdp.connect(port, 90000);
}
async function quit() {
  const ended = new Promise((resolve) => child.once("exit", resolve));
  await cdp.send("Browser.close").catch(() => {});
  await Promise.race([ended, sleep(30000)]);
  cdp.close();
  child.kill();
}

// 127.0.0.1 and localhost are two sites. Each page shows the cookies the server was sent.
const server = http.createServer((request, response) => {
  response.setHeader("content-type", "text/html");
  const { port: here } = server.address();
  const link = (id, href, rest = "") => `<p><a id="${id}" href="${href}" ${rest}>${id}</a></p>`;
  response.end(`<!doctype html><title>${request.url}</title><pre id="sent">${request.headers.cookie ?? ""}</pre>
${link("plain", "/plain")}${link("middle", "/middle")}${link("noopener", "/noopener", 'target="_blank" rel="noopener"')}
${link("opener", "/opener", 'target="_blank" rel="opener"')}${link("other", `http://localhost:${here}/other`, 'target="_blank"')}
<p><button id="script" onclick="window.open('/script')">script</button></p>
<p><button id="alone" onclick="window.open('/alone', '_blank', 'noopener')">alone</button></p>`);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const site = `http://127.0.0.1:${server.address().port}`;
const otherSite = `http://localhost:${server.address().port}`;

const isPage = (target) => target.type === "page";
async function newTarget(known, matches, seconds = 20) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(300)) {
    const found = (await cdp.targets()).find((target) => isPage(target) && !known.has(target.targetId) && matches(target.url));
    if (found) return cdp.page(found.targetId);
  }
  throw new Error("no new tab appeared");
}
const knownTargets = async () => new Set((await cdp.targets()).map((target) => target.targetId));

const settings = {
  async open() {
    this.page = await cdp.newPage("about:blank");
    await this.page.goto("chrome://settings/privacy", { settleMs: 1500 });
  },
  ask(message, ...args) {
    return this.page.eval(`import("chrome://resources/js/cr.js").then((cr) => cr.sendWithPromise(${[message, ...args].map((part) => JSON.stringify(part)).join(", ")}))`);
  },
  async tabIn(container) {
    const known = await knownTargets();
    await this.page.eval(`chrome.send("orbitOpenContainer", [${JSON.stringify(container.id)}])`);
    return newTarget(known, () => true);
  },
};

const mark = (page, who) =>
  page.eval(`(async () => {
    document.cookie = "who=${who}; max-age=86400; path=/";
    localStorage.setItem("who", "${who}");
    const cache = await caches.open("who");
    await cache.put("/who", new Response("${who}"));
    await new Promise((resolve, reject) => {
      const open = indexedDB.open("who", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("s").put("${who}", "who");
      open.onsuccess = () => { open.result.close(); resolve(); };
      open.onerror = () => reject(open.error);
    });
  })()`);
/** Who the page thinks it is, by each kind of storage. Empty where nothing is stored. */
const read = (page) =>
  page.eval(`(async () => {
    const cached = await (await caches.match("/who"))?.text();
    const stored = (await indexedDB.databases()).some(({ name }) => name === "who") && await new Promise((resolve) => {
      const open = indexedDB.open("who");
      open.onsuccess = () => { const get = open.result.transaction("s").objectStore("s").get("who"); get.onsuccess = () => { open.result.close(); resolve(get.result); }; };
      open.onerror = () => resolve("");
    });
    return [document.cookie, localStorage.getItem("who") ?? "", cached ?? "", stored || ""];
  })()`);
const all = (who) => [`who=${who}`, who, who, who];
const nothing = ["", "", "", ""];
const sent = (page) => page.eval(`[document.getElementById("sent")?.textContent, localStorage.getItem("who")]`);

async function click(page, id, button = "left") {
  const { x, y } = await page.eval(`(() => { const box = document.getElementById("${id}").getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x, y, button, clickCount: 1 });
}

try {
  await start({ window: false });
  // On a new profile the extension replaces the new tab pages open at that moment; the first becomes its welcome page.
  await settle(async () => (await cdp.targets()).some((target) => target.url === `chrome-extension://${extensionId}/welcome/welcome.html`), true, 150);
  await settings.open();
  expect("none at first", await settings.ask("orbitGetContainers"), []);
  await settings.ask("orbitSaveContainer", "", "Work", "orange");
  const list = await settings.ask("orbitSaveContainer", "", "Bank", "green");
  expect("two added", list.map(({ name, color }) => [name, color]), [["Work", "orange"], ["Bank", "green"]]);
  const [work, bank] = list;

  const workTab = await settings.tabIn(work);
  const startPage = () => workTab.eval(`(async () => [location.href, document.body.childElementCount > 0, typeof (await chrome.storage.local.get(null))])()`);
  const wantedStart = [`chrome-extension://${extensionId}/newtab/newtab.html`, true, "object"];
  expect("the new tab page works inside", await settle(startPage, wantedStart), wantedStart);

  const bankTab = await settings.tabIn(bank);
  const normalTab = await cdp.newPage("about:blank");
  const tabs = [["work", workTab], ["bank", bankTab], ["normal", normalTab]];
  for (const [who, tab] of tabs) {
    for (const where of [otherSite, site]) {
      await tab.goto(`${where}/start`);
      expect(`${who} starts empty on ${new URL(where).hostname}`, await read(tab), nothing);
      await mark(tab, who);
    }
  }
  for (const [who, tab] of tabs) {
    await tab.goto(`${site}/again`);
    expect(`${who} keeps its own data`, await read(tab), all(who));
    expect(`the site is sent the cookies of ${who} only`, await sent(tab), [`who=${who}`, who]);
  }

  const channel = `new Promise((resolve) => { const c = new BroadcastChannel("orbit"); c.onmessage = (e) => resolve(e.data); setTimeout(() => resolve("silence"), 3000); })`;
  const [heard] = await Promise.all([normalTab.eval(channel), sleep(500).then(() => bankTab.eval(`new BroadcastChannel("orbit").postMessage("hello")`))]);
  expect("pages cannot talk across", heard, "silence");

  for (const [id, button] of [["middle", "middle"], ["noopener"], ["opener"], ["script"], ["alone"], ["other"]]) {
    for (const [who, tab] of [["bank", bankTab], ["normal", normalTab]]) {
      const known = await knownTargets();
      await click(tab, id, button);
      try {
        const opened = await newTarget(known, (url) => url.endsWith(`/${id}`));
        expect(`a link from ${who} stays inside (${id})`, await settle(() => sent(opened), [`who=${who}`, who]), [`who=${who}`, who]);
        await opened.close();
      } catch (error) {
        expect(`a link from ${who} opens (${id})`, error.message, "a new tab");
      }
      await cdp.send("Target.activateTarget", { targetId: tab.targetId });
    }
  }
  await click(bankTab, "plain");
  const plain = () => bankTab.eval(`[location.pathname, document.getElementById("sent")?.textContent]`);
  expect("a link in the same tab stays inside", await settle(plain, ["/plain", "who=bank"]), ["/plain", "who=bank"]);

  const extensionPage = await cdp.newPage("about:blank");
  await extensionPage.goto("chrome://newtab", { settleMs: 1000 });
  const ads = () => extensionPage.eval(`chrome.storage.local.get("stats").then(({ stats }) => Object.values(stats?.days ?? {}).reduce((sum, day) => sum + (day.ads ?? 0), 0))`);
  const adsBefore = await ads();
  await bankTab.eval(`fetch("https://adnxs.com/orbit-check.js", { mode: "no-cors" }).then(() => "loaded", () => "failed")`);
  expect("Shields blocks and counts ads inside", await settle(async () => (await ads()) > adsBefore, true), true);

  await bankTab.goto(`${site}/bank-tab`);
  await normalTab.goto(`${site}/normal-tab`);
  await workTab.goto(`${site}/work-tab`);
  await sleep(4000);
  await quit();

  await start();
  const restored = async (name) => {
    const tab = await newTarget(new Set(), (url) => url.endsWith(`/${name}`), 40);
    await cdp.send("Target.activateTarget", { targetId: tab.targetId });
    return tab;
  };
  const back = {};
  for (const who of ["work", "bank", "normal"]) {
    back[who] = await restored(`${who}-tab`);
    expect(`after a restart, the tab of ${who} is itself`, await settle(() => sent(back[who]), [`who=${who}`, who]), [`who=${who}`, who]);
    expect(`after a restart, the data of ${who} is there`, await settle(() => read(back[who]), all(who)), all(who));
  }
  await settings.open();
  expect("the list is kept", await settings.ask("orbitGetContainers"), list);

  expect("clearing one answers", await settings.ask("orbitClearContainer", work.id), true);
  await back.work.goto(`${site}/cleared`);
  expect("the cleared one is empty", await read(back.work), nothing);
  for (const who of ["bank", "normal"]) {
    await back[who].goto(`${site}/not-cleared`);
    expect(`${who} is not cleared with it`, await read(back[who]), all(who));
  }

  const tools = await cdp.newPage("about:blank");
  await tools.goto("chrome://newtab", { settleMs: 1000 });
  await tools.eval(`chrome.browsingData.remove({ since: 0 }, { cookies: true, localStorage: true, indexedDB: true, cacheStorage: true })`);
  for (const who of ["bank", "normal"]) {
    const emptied = async () => {
      await back[who].goto(`${site}/emptied`);
      return read(back[who]);
    };
    expect(`deleting browsing data covers ${who}`, await settle(emptied, nothing), nothing);
  }

  const folder = (container) => path.join(profile, "Default", "Storage", "ext", `orbit-container-${container.id}`);
  expect("each has a folder", [fs.existsSync(folder(work)), fs.existsSync(folder(bank))], [true, true]);
  expect("one is deleted", (await settings.ask("orbitDeleteContainer", work.id)).map(({ name }) => name), ["Bank"]);
  const open = async () => (await cdp.targets()).filter(({ targetId }) => [back.work.targetId, back.bank.targetId].includes(targetId)).length;
  expect("its tab closes, the other stays", await settle(open, 1), 1);
  await quit();
  const saved = JSON.parse(fs.readFileSync(path.join(profile, "Default", "Preferences"), "utf8"));
  expect("cleaning at the next start is saved", saved.storage_partitions?.should_garbage_collect, true);
  await start();
  expect("its folder is gone after a restart, the other stays", await settle(async () => [fs.existsSync(folder(work)), fs.existsSync(folder(bank))], [false, true], 60), [false, true]);
} catch (error) {
  console.log(`FAIL containers, stopped: ${error.message}`);
  failures.push(error.message);
} finally {
  if (cdp) await quit();
  server.close();
}
if (failures.length) {
  console.log(`${failures.length} container check(s) failed`);
  process.exit(1);
}
console.log("all container checks passed");
process.exit(0);
