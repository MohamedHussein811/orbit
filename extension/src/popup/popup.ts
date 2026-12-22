// Shields popup: what was blocked on this page, and the switch for this site.

import { localizePage, t } from "../shared/i18n.ts";
import { siteOf, type BlockedHost, type Message, type TabState } from "../shared/shields.ts";
import type { Category } from "../shared/stats.ts";
import { COOKIE_CHOICES, isDefault, type CookieChoice, type SiteOptions } from "../shared/site-options.ts";
import { FINGERPRINT_LEVELS, sanitizePrivacy } from "../shared/privacy.ts";
import { reportUrl } from "../shared/report.ts";
import { runningVersion } from "../shared/updates.ts";

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const toggle = byId<HTMLInputElement>("switch");
const locale = chrome.i18n.getUILanguage();

const CATEGORY_NAME: Record<Category, string> = { ads: "ads", trackers: "trackers", threats: "threats" };

function showBlocked(blocked: Record<Category, BlockedHost[]>): void {
  const list = byId("blocked-list");
  const groups = (Object.keys(CATEGORY_NAME) as Category[]).filter((category) => blocked[category].length > 0);
  if (groups.length === 0) {
    const empty = document.createElement("p");
    empty.className = "blocked-empty";
    empty.textContent = t("nothingBlocked");
    list.replaceChildren(empty);
    return;
  }
  list.replaceChildren(
    ...groups.map((category) => {
      const group = document.createElement("section");
      const heading = document.createElement("h2");
      heading.textContent = t(CATEGORY_NAME[category]);
      const rows = document.createElement("ul");
      for (const { host, count } of blocked[category]) {
        const row = document.createElement("li");
        const name = document.createElement("span");
        name.className = "blocked-host";
        name.dir = "ltr";
        name.textContent = host;
        name.title = host;
        const times = document.createElement("span");
        times.className = "blocked-count";
        times.textContent = count.toLocaleString(locale);
        row.append(name, times);
        rows.append(row);
      }
      group.append(heading, rows);
      return group;
    }),
  );
}

function showState(on: boolean): void {
  byId("switch-label").textContent = on ? t("shieldsOn") : t("shieldsOffForSite");
  document.body.classList.toggle("off", !on);
}

async function showCounts(tabId: number): Promise<TabState> {
  const request: Message = { type: "tab-state", tabId };
  const state = (await chrome.runtime.sendMessage(request)) as TabState;
  byId("ads").textContent = state.counts.ads.toLocaleString(locale);
  byId("trackers").textContent = state.counts.trackers.toLocaleString(locale);
  byId("threats").textContent = state.counts.threats.toLocaleString(locale);
  showBlocked(state.blocked);
  return state;
}

const LEVEL_NAMES = { off: "fpOff", standard: "fpStandard", strict: "fpStrict" } as const;
const COOKIE_NAMES: Record<CookieChoice, string> = { default: "cookiesDefault", allow: "cookiesAllow", block: "cookiesBlock" };

function fill(select: HTMLSelectElement, choices: ReadonlyArray<[value: string, label: string]>, current: string): void {
  select.replaceChildren(...choices.map(([value, label]) => new Option(label, value, false, value === current)));
}

function showOptions(tab: chrome.tabs.Tab, host: string, state: TabState): void {
  const panel = byId<HTMLDetailsElement>("site-options");
  const scripts = byId<HTMLInputElement>("block-scripts");
  const level = byId<HTMLSelectElement>("site-fingerprinting");
  const cookies = byId<HTMLSelectElement>("site-cookies");
  const controls = [scripts, level, cookies];
  let options = state.options;
  const draw = () => {
    scripts.checked = options.blockScripts;
    fill(level, [["default", t("sameAsEverywhere", t(LEVEL_NAMES[state.fingerprinting]))], ...FINGERPRINT_LEVELS.map((id): [string, string] => [id, t(LEVEL_NAMES[id])])], options.fingerprinting);
    fill(cookies, COOKIE_CHOICES.map((id): [string, string] => [id, t(COOKIE_NAMES[id])]), options.cookies);
  };
  draw();
  panel.open = !isDefault(options);
  panel.hidden = false;
  const save = async () => {
    const next = { blockScripts: scripts.checked, cookies: cookies.value, fingerprinting: level.value } as SiteOptions;
    for (const control of controls) control.disabled = true;
    const message: Message = { type: "set-site-options", ...(tab.id === undefined ? {} : { tabId: tab.id }), host, options: next, incognito: tab.incognito };
    const reply = (await chrome.runtime.sendMessage(message).catch(() => undefined)) as { ok?: boolean } | undefined;
    for (const control of controls) control.disabled = false;
    if (reply?.ok) options = next;
    byId("options-note").textContent = reply?.ok ? "" : t("optionsFailed");
    draw();
  };
  for (const control of controls) control.onchange = () => void save();
}

/** Private windows forget everything by themselves, so these choices are for normal ones. */
function showForget(host: string, chosen: boolean): void {
  const choice = byId<HTMLInputElement>("forget-switch");
  const now = byId<HTMLButtonElement>("forget-now");
  const note = byId("forget-note");
  const send = async (message: Message, done: string): Promise<boolean> => {
    choice.disabled = now.disabled = true;
    const reply = (await chrome.runtime.sendMessage(message).catch(() => undefined)) as { ok?: boolean } | undefined;
    choice.disabled = now.disabled = false;
    note.textContent = reply?.ok ? done : t("forgetFailed");
    return Boolean(reply?.ok);
  };
  choice.checked = chosen;
  choice.addEventListener("change", async () => {
    const enabled = choice.checked;
    if (!(await send({ type: "set-forget", host, enabled }, enabled ? t("forgetOnCloseNote") : ""))) choice.checked = !enabled;
  });
  now.addEventListener("click", () => void send({ type: "forget-now", host }, t("forgetDone")));
  byId("forget").hidden = false;
}

async function main(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  const host = siteOf(tab.url);
  const tabId = tab.id;
  const state = await showCounts(tabId);
  // Keep counting while the popup stays open.
  chrome.storage.session.onChanged.addListener((changes) => {
    if (changes.tabCounts || changes.tabHosts) void showCounts(tabId);
  });

  byId("host").textContent = host ?? t("thisPage");
  if (!host) {
    toggle.disabled = true;
    toggle.checked = false;
    byId("switch-label").textContent = t("shieldsWebsitesOnly");
    document.body.classList.add("off");
    return;
  }
  const reader = byId<HTMLButtonElement>("reader");
  reader.hidden = false;
  reader.addEventListener("click", async () => {
    reader.disabled = true;
    const reply = (await chrome.runtime.sendMessage({ type: "open-reader", tabId } satisfies Message).catch(() => undefined)) as { found?: boolean } | undefined;
    if (reply?.found) return window.close();
    byId("reader-note").textContent = t("readerNone");
  });
  if (!tab.incognito) showForget(host, state.forget);
  const off = state.sitesOff.includes(host);
  if (!off) showOptions(tab, host, state);
  byId("pick").hidden = off;
  byId("pick").addEventListener("click", async () => {
    await chrome.runtime.sendMessage({ type: "pick-element", tabId } satisfies Message);
    window.close();
  });
  const showHidden = byId("show-hidden");
  showHidden.hidden = off || state.hidden === 0;
  showHidden.textContent = t("showHidden", state.hidden.toLocaleString(locale));
  showHidden.addEventListener("click", async () => {
    await chrome.runtime.sendMessage({ type: "show-elements", tabId, host, incognito: tab.incognito } satisfies Message);
    showHidden.hidden = true;
  });
  byId("report").hidden = false;
  byId("report").addEventListener("click", async () => {
    const [now, { privacy }, { os }] = await Promise.all([showCounts(tabId), chrome.storage.local.get("privacy"), chrome.runtime.getPlatformInfo()]);
    const { optional, blockedSocial } = sanitizePrivacy(privacy);
    const url = reportUrl({ host, version: `${chrome.runtime.getManifest().version}, Chromium ${await runningVersion()}`, os, shieldsOn: toggle.checked, options: now.options, extras: [...optional, ...blockedSocial] });
    await chrome.tabs.create({ url });
    window.close();
  });
  toggle.checked = !off;
  showState(!off);
  toggle.addEventListener("change", async () => {
    const enabled = toggle.checked;
    const message: Message = { type: "set-shields", tabId, host, enabled, incognito: tab.incognito };
    toggle.disabled = true;
    showState(enabled);
    const reply = (await chrome.runtime.sendMessage(message).catch((error: Error) => ({ error: error.message }))) as { ok?: boolean; error?: string } | undefined;
    toggle.disabled = false;
    if (reply?.ok) {
      byId("site-options").hidden = byId("pick").hidden = !enabled;
      showHidden.hidden = !enabled || state.hidden === 0;
      if (enabled) showOptions(tab, host, await showCounts(tabId));
      return;
    }
    toggle.checked = !enabled;
    showState(!enabled);
    byId("switch-label").textContent = t("shieldsSwitchFailed");
  });
}

document.documentElement.dataset.theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
localizePage();

byId("privacy").addEventListener("click", () => {
  void chrome.runtime.openOptionsPage();
});

byId("siteSettings").addEventListener("click", () => {
  void chrome.tabs.create({ url: "chrome://settings/content" });
});

void main();
