// Forgets chosen sites: cookies, stored data and cached files go when the site's last tab closes,
// and again when Orbit starts, for sites that were open when it closed. Private windows forget
// everything by themselves.

import { closedSites, forgetName, forgottenSite, originsOf, sanitizeOrigins, type ForgetOrigins } from "../shared/forget.ts";
import { normalizeHosts, siteOf } from "../shared/shields.ts";

/** Leaves time to bring back a tab closed by mistake. */
const FORGET_DELAY_MS = 5000;

const DATA: chrome.browsingData.DataTypeSet = {
  cache: true,
  cacheStorage: true,
  cookies: true,
  fileSystems: true,
  indexedDB: true,
  localStorage: true,
  serviceWorkers: true,
  webSQL: true,
};

let queue: Promise<unknown> = Promise.resolve();

function serialized<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => {});
  return next;
}

export async function forgetSites(): Promise<string[]> {
  const { forgetSites: sites } = await chrome.storage.local.get("forgetSites");
  return normalizeHosts(sites);
}

async function readOrigins(): Promise<ForgetOrigins> {
  const { forgetOrigins } = await chrome.storage.local.get("forgetOrigins");
  return sanitizeOrigins(forgetOrigins);
}

/** Chosen sites each open tab has shown. */
async function readTabs(): Promise<Record<string, string[]>> {
  const { forgetTabs } = await chrome.storage.session.get("forgetTabs");
  return (forgetTabs as Record<string, string[]> | undefined) ?? {};
}

async function note(tabId: number, url: string | undefined): Promise<void> {
  const host = siteOf(url);
  const site = host && forgottenSite(host, await forgetSites());
  if (!site) return;
  const [tabs, origins] = await Promise.all([readTabs(), readOrigins()]);
  tabs[tabId] = [...new Set([...(tabs[tabId] ?? []), site])];
  origins[site] = [...new Set([...(origins[site] ?? []), new URL(url!).origin])];
  await Promise.all([chrome.storage.session.set({ forgetTabs: tabs }), chrome.storage.local.set({ forgetOrigins: origins })]);
}

async function noteOpenTabs(): Promise<void> {
  for (const tab of await chrome.tabs.query({})) {
    if (tab.id !== undefined && !tab.incognito) await note(tab.id, tab.url);
  }
}

async function clear(site: string): Promise<void> {
  const origins = await readOrigins();
  await chrome.browsingData.remove({ since: 0, origins: originsOf(site, origins[site]) as [string, ...string[]] }, DATA);
  delete origins[site];
  await chrome.storage.local.set({ forgetOrigins: origins });
}

chrome.webNavigation.onCommitted.addListener(({ tabId, frameId, url }) => {
  if (frameId !== 0 || tabId < 0 || !siteOf(url)) return;
  void serialized(async () => {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (tab && !tab.incognito) await note(tabId, url);
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void (async () => {
    const closed = await serialized(async () => {
      const tabs = await readTabs();
      const sites = tabs[tabId] ?? [];
      if (sites.length === 0) return sites;
      delete tabs[tabId];
      await chrome.storage.session.set({ forgetTabs: tabs });
      return sites;
    });
    if (closed.length === 0) return;
    await new Promise((resolve) => setTimeout(resolve, FORGET_DELAY_MS));
    await serialized(async () => {
      const chosen = await forgetSites();
      const gone = closedSites(closed, Object.values(await readTabs())).filter((site) => chosen.includes(site));
      for (const site of gone) await clear(site);
    });
  })();
});

/** Turns the choice for a site on or off. Tabs that show it now count from here on. */
export function setForget(host: string, enabled: boolean): Promise<void> {
  return serialized(async () => {
    const sites = await forgetSites();
    if (enabled) {
      await chrome.storage.local.set({ forgetSites: normalizeHosts([...sites, forgetName(host)]) });
      await noteOpenTabs();
      return;
    }
    const site = forgottenSite(host, sites);
    const origins = await readOrigins();
    if (site) delete origins[site];
    await chrome.storage.local.set({ forgetSites: sites.filter((other) => other !== site), forgetOrigins: origins });
  });
}

/** Clears a site at once and reloads its tabs, so none of them keeps the old data. */
export function forgetNow(host: string): Promise<void> {
  return serialized(async () => {
    const site = forgetName(host);
    await clear(site);
    const tabs = await chrome.tabs.query({});
    await Promise.all(
      tabs
        .filter((tab) => tab.id !== undefined && !tab.incognito && forgottenSite(siteOf(tab.url) ?? "", [site]))
        .map((tab) => chrome.tabs.reload(tab.id!, { bypassCache: true }).catch(() => {})),
    );
    await noteOpenTabs();
  });
}

/** Clears the sites that were still open when Orbit last closed. */
export function forgetAtStartup(): Promise<void> {
  return serialized(async () => {
    const sites = await forgetSites();
    for (const site of Object.keys(await readOrigins())) {
      if (sites.includes(site)) await clear(site);
    }
    await noteOpenTabs();
  });
}

/** Picks up tabs that were open before this extension started or updated. */
export function watchOpenTabs(): Promise<void> {
  return serialized(noteOpenTabs);
}
