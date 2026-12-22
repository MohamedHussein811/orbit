// Choices for one site in the Shields panel. A choice covers the site and its subdomains, and holds
// only while Shields is on there.

import { FINGERPRINT_LEVELS, type FingerprintLevel } from "./privacy.ts";
import { hostSuffixes, normalizeHosts } from "./shields.ts";

/** "default" blocks cookies of other sites, as everywhere. */
export const COOKIE_CHOICES = ["default", "allow", "block"] as const;
export type CookieChoice = (typeof COOKIE_CHOICES)[number];

export interface SiteOptions {
  blockScripts: boolean;
  cookies: CookieChoice;
  /** "default" is the level chosen for every site. */
  fingerprinting: FingerprintLevel | "default";
}

export type SiteOptionsMap = Record<string, SiteOptions>;

export const NO_OPTIONS: SiteOptions = { blockScripts: false, cookies: "default", fingerprinting: "default" };

export function sanitizeOptions(raw: unknown): SiteOptions {
  const source = (raw ?? {}) as Partial<SiteOptions>;
  return {
    blockScripts: source.blockScripts === true,
    cookies: COOKIE_CHOICES.includes(source.cookies as CookieChoice) ? (source.cookies as CookieChoice) : "default",
    fingerprinting: FINGERPRINT_LEVELS.includes(source.fingerprinting as FingerprintLevel) ? (source.fingerprinting as FingerprintLevel) : "default",
  };
}

export const isDefault = (options: SiteOptions) => !options.blockScripts && options.cookies === "default" && options.fingerprinting === "default";

export function sanitizeSiteOptions(raw: unknown): SiteOptionsMap {
  if (!raw || typeof raw !== "object") return {};
  return Object.fromEntries(
    Object.entries(raw)
      .filter(([host]) => normalizeHosts([host])[0] === host)
      .map(([host, options]) => [host, sanitizeOptions(options)]),
  );
}

/** The listed site this host belongs to, the closest one first, or null. */
export function siteWithin(host: string, sites: readonly string[]): string | null {
  return [host, ...hostSuffixes(host)].find((suffix) => sites.includes(suffix)) ?? null;
}

export function optionsFor(host: string, map: SiteOptionsMap): SiteOptions {
  const site = siteWithin(host, Object.keys(map));
  return site ? map[site]! : NO_OPTIONS;
}

/** The map with a site's options replaced. Default options leave no entry, unless |keepDefault|. */
export function withOptions(map: SiteOptionsMap, host: string, options: SiteOptions, keepDefault = false): SiteOptionsMap {
  const site = siteWithin(host, Object.keys(map)) ?? host;
  const { [site]: _, ...rest } = map;
  return isDefault(options) && !keepDefault ? rest : { ...rest, [site]: options };
}

/** Options in force: none on sites with Shields off. */
function inForce(host: string, map: SiteOptionsMap, hostsOff: readonly string[]): SiteOptions {
  return siteWithin(host, hostsOff) ? NO_OPTIONS : optionsFor(host, map);
}

export interface ContentRule {
  type: "javascript" | "cookies";
  primaryPattern: string;
  secondaryPattern?: string;
  setting: "allow" | "block";
}

export function sitePattern(host: string): string {
  return /^\d+(\.\d+){3}$/.test(host) ? `*://${host}/*` : `*://*.${host}/*`;
}

/** The browser's site settings for |options|, where |under| is what already applies beneath them. */
function contentRules(host: string, options: SiteOptions, under: SiteOptions): ContentRule[] {
  const site = sitePattern(host);
  const rules: ContentRule[] = [];
  if (options.blockScripts !== under.blockScripts) rules.push({ type: "javascript", primaryPattern: site, setting: options.blockScripts ? "block" : "allow" });
  if (options.cookies !== under.cookies) {
    if (options.cookies === "block") rules.push({ type: "cookies", primaryPattern: site, setting: "block" });
    else if (under.cookies === "block") rules.push({ type: "cookies", primaryPattern: site, setting: "allow" });
    if (options.cookies === "allow") rules.push({ type: "cookies", primaryPattern: "<all_urls>", secondaryPattern: site, setting: "allow" });
    else if (under.cookies === "allow") rules.push({ type: "cookies", primaryPattern: "<all_urls>", secondaryPattern: site, setting: "block" });
  }
  return rules;
}

export function regularRules(map: SiteOptionsMap, hostsOff: readonly string[]): ContentRule[] {
  return Object.keys(map)
    .sort()
    .flatMap((host) => contentRules(host, inForce(host, map, hostsOff), NO_OPTIONS));
}

/** Rules for private windows, which start from those of normal windows. */
export function privateRules(map: SiteOptionsMap, hostsOff: readonly string[], privateMap: SiteOptionsMap, privateHostsOff: readonly string[]): ContentRule[] {
  const off = [...hostsOff, ...privateHostsOff];
  const hosts = [...new Set([...Object.keys(map), ...Object.keys(privateMap)])].sort();
  return hosts.flatMap((host) => {
    const own = siteWithin(host, Object.keys(privateMap)) ? privateMap : map;
    return contentRules(host, inForce(host, own, off), inForce(host, map, hostsOff));
  });
}

/** Sites with a fingerprinting level of their own, by level. */
export function sitesByLevel(map: SiteOptionsMap): Record<FingerprintLevel, string[]> {
  const out: Record<FingerprintLevel, string[]> = { off: [], standard: [], strict: [] };
  for (const [host, { fingerprinting }] of Object.entries(map)) if (fingerprinting !== "default") out[fingerprinting].push(host);
  return out;
}
