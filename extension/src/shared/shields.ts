// Shared facts about blocking, used by the background worker and its tests.

import type { FingerprintLevel, PrivacySettings } from "./privacy.ts";
import type { ReaderSettings } from "./reader.ts";
import type { SiteOptions } from "./site-options.ts";
import type { Category } from "./stats.ts";

/** Compiled allow rules start at this ID (see filter-compiler.mjs). They do not count as blocks. */
export const ALLOW_ID_BASE = 1_000_000;

/** Custom filters get dynamic rules from here up; the ones below are Orbit's own switches. */
export const CUSTOM_BLOCK_ID = 10;
/** Custom rules from here up only take tracking parameters out of addresses. */
export const CUSTOM_PARAMS_ID = 500_000;

const isCustomBlock = (rulesetId: string, ruleId: number) => rulesetId === "_dynamic" && ruleId >= CUSTOM_BLOCK_ID && ruleId < CUSTOM_PARAMS_ID;

const RULESET_CATEGORY: Record<string, Category> = { ads: "ads", trackers: "trackers", "tracking-pages": "trackers", threats: "threats" };

/** Returns what a matched rule counts as, or null if it blocked nothing. */
export function categoryOfMatch(rulesetId: string, ruleId: number): Category | null {
  if (ruleId >= ALLOW_ID_BASE) return null;
  if (isCustomBlock(rulesetId, ruleId)) return "ads";
  return RULESET_CATEGORY[rulesetId] ?? null;
}

/** Whether a matched rule comes from a filter list, whose page blocks open the warning page. */
export function isListedBlock(rulesetId: string, ruleId: number): boolean {
  return isCustomBlock(rulesetId, ruleId) || (ruleId < ALLOW_ID_BASE && /^(ads|trackers|tracking-pages|optional-.+)$/.test(rulesetId));
}

/** The host a per-site switch applies to. Only web pages have one. */
export function siteOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function normalizeHosts(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const hosts = raw.filter((host): host is string => typeof host === "string" && /^[a-z0-9.-]+$/i.test(host)).map((host) => host.toLowerCase());
  return [...new Set(hosts)].sort();
}

/** One rule that switches blocking off for the listed hosts, including everything their pages load. */
export function allowRule(id: number, hosts: readonly string[]): chrome.declarativeNetRequest.Rule {
  return {
    id,
    priority: 100,
    action: { type: "allowAllRequests" as chrome.declarativeNetRequest.RuleActionType },
    condition: {
      requestDomains: [...hosts],
      resourceTypes: ["main_frame", "sub_frame"] as chrome.declarativeNetRequest.ResourceType[],
    },
  };
}

const SHARD_COUNT = 64;

/** Must match cosmeticShard in filter-compiler.mjs. */
export function cosmeticShard(host: string): number {
  let value = 0x811c9dc5;
  for (let i = 0; i < host.length; i++) {
    value ^= host.charCodeAt(i);
    value = Math.imul(value, 0x01000193);
  }
  return (value >>> 0) % SHARD_COUNT;
}

/** A site's rules also apply to its subdomains: a.b.example gets rules for b.example and example. */
export function hostSuffixes(host: string): string[] {
  const parts = host.split(".");
  const out: string[] = [];
  for (let i = 0; i < parts.length - 1; i++) out.push(parts.slice(i).join("."));
  return out;
}

export interface SiteCosmetic {
  hide?: string[];
  show?: string[];
  /** Selector and declarations, from `:style()` filters. */
  style?: Array<[string, string]>;
}

const important = (declarations: string) =>
  declarations
    .split(";")
    .map((declaration) => declaration.trim())
    .filter(Boolean)
    .map((declaration) => (/!important$/i.test(declaration) ? declaration : `${declaration} !important`))
    .join(";");

/** Stylesheet for one site. Selectors stay in separate rules so a rejected one affects nothing else. */
export function cosmeticCss(entries: readonly SiteCosmetic[]): string {
  const show = new Set(entries.flatMap((entry) => entry.show ?? []));
  const hide = entries.flatMap((entry) => entry.hide ?? []).filter((selector) => !show.has(selector));
  const style = entries.flatMap((entry) => entry.style ?? []);
  return [
    ...hide.map((selector) => `${selector}{display:none!important}`),
    ...[...show].map((selector) => `${selector}{display:revert!important}`),
    ...style.map(([selector, declarations]) => `${selector}{${important(declarations)}}`),
  ].join("\n");
}

/** Sites where the lists turn hiding off (see compileHidingExceptions in filter-compiler.mjs). */
export interface HidingExceptions {
  generic: string[];
  specific: string[];
}

export type Message =
  | { type: "tab-state"; tabId: number }
  | { type: "set-shields"; tabId?: number; host: string; enabled: boolean; incognito: boolean }
  | { type: "set-site-options"; tabId?: number; host: string; options: SiteOptions; incognito: boolean }
  | { type: "pick-element"; tabId: number }
  | { type: "hide-element"; selector: string }
  | { type: "show-elements"; tabId?: number; host: string; selector?: string; incognito: boolean }
  | { type: "set-forget"; host: string; enabled: boolean }
  | { type: "forget-now"; host: string }
  | { type: "continue-to-site"; host: string }
  | { type: "listed-address" }
  | { type: "reset-stats" }
  | { type: "set-custom-text"; text: string }
  | { type: "add-filter-list"; url: string }
  | { type: "change-filter-list"; url: string; change: "on" | "off" | "remove" }
  | { type: "update-filter-lists" }
  | { type: "open-workspace"; id: string; closeOthers: boolean }
  | { type: "page-missing" }
  | { type: "open-reader"; tabId: number }
  | { type: "article-found" }
  | { type: "set-reader"; settings: ReaderSettings }
  | { type: "stop-archive-offers" }
  | { type: "open-intent" }
  | { type: "leave-amp"; canonical: string; url: string }
  | { type: "set-privacy"; settings: PrivacySettings };

/** Blocked requests per host for one tab, kept in memory while the tab is open. */
export type BlockedHosts = Record<Category, Record<string, number>>;

/** Hosts listed per category, so one busy page cannot grow the list without end. */
export const MAX_BLOCKED_HOSTS = 100;

export function emptyBlockedHosts(): BlockedHosts {
  return { ads: {}, trackers: {}, threats: {} };
}

export function addBlockedHost(hosts: BlockedHosts, category: Category, url: string, count = 1): void {
  const host = siteOf(url);
  if (!host) return;
  const list = hosts[category];
  if (!(host in list) && Object.keys(list).length >= MAX_BLOCKED_HOSTS) return;
  list[host] = (list[host] ?? 0) + count;
}

/** Most blocked first, then by name. */
export function blockedList(hosts: Record<string, number> | undefined): BlockedHost[] {
  return Object.entries(hosts ?? {})
    .map(([host, count]) => ({ host, count }))
    .sort((a, b) => b.count - a.count || a.host.localeCompare(b.host));
}

export interface BlockedHost {
  host: string;
  count: number;
}

export interface TabState {
  counts: Record<Category, number>;
  blocked: Record<Category, BlockedHost[]>;
  sitesOff: string[];
  /** Whether this site is forgotten when its last tab closes. */
  forget: boolean;
  options: SiteOptions;
  /** Elements the person hid on this site. */
  hidden: number;
  /** The level used where the site has none of its own. */
  fingerprinting: FingerprintLevel;
}
