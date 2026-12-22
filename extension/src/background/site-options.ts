// Applies the choices made for single sites. Those of normal windows are stored; those of private
// windows last until the last private window closes.

import { privateRules, regularRules, sanitizeSiteOptions, sitesByLevel, type ContentRule, type SiteOptionsMap } from "../shared/site-options.ts";
import type { FingerprintLevel } from "../shared/privacy.ts";

export async function siteOptions(): Promise<SiteOptionsMap> {
  const { siteOptions } = await chrome.storage.local.get("siteOptions");
  return sanitizeSiteOptions(siteOptions);
}

export async function privateSiteOptions(): Promise<SiteOptionsMap> {
  const { privateSiteOptions } = await chrome.storage.session.get("privateSiteOptions");
  return sanitizeSiteOptions(privateSiteOptions);
}

/** Content scripts cannot tell windows apart, so a private choice counts everywhere meanwhile. */
export async function siteLevels(): Promise<Record<FingerprintLevel, string[]>> {
  return sitesByLevel({ ...(await siteOptions()), ...(await privateSiteOptions()) });
}

const TYPES = ["javascript", "cookies"] as const;

/** Replaces this extension's site settings, but only when they differ from the last ones set. */
async function replaceRules(rules: readonly ContentRule[], scope: "regular" | "incognito_session_only", area: chrome.storage.StorageArea, key: string): Promise<void> {
  const wanted = JSON.stringify(rules);
  const { [key]: applied = "[]" } = await area.get(key);
  if (applied === wanted) return;
  await Promise.all(TYPES.map((type) => chrome.contentSettings[type].clear({ scope })));
  for (const { type, ...details } of rules) await chrome.contentSettings[type].set({ ...details, scope } as chrome.contentSettings.ContentSettingSetParams<"allow" | "block">);
  await area.set({ [key]: wanted });
}

export async function applySiteRules(hostsOff: readonly string[], privateHostsOff: readonly string[]): Promise<void> {
  const [map, privateMap, windows] = await Promise.all([siteOptions(), privateSiteOptions(), chrome.windows.getAll()]);
  await replaceRules(regularRules(map, hostsOff), "regular", chrome.storage.local, "siteRules");
  if (!windows.some((window) => window.incognito)) return;
  await replaceRules(privateRules(map, hostsOff, privateMap, privateHostsOff), "incognito_session_only", chrome.storage.session, "privateSiteRules");
}
