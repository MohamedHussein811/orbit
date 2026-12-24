// Filters people write themselves, and filter lists they subscribe to by address.

import { compileCosmetic, compileFilters, compileHidingExceptions, compilePages, compileParams, compilePopups, hostToAscii, preprocess, type PopupRules } from "./filter-compiler.mjs";
import { isSelector } from "./hides.ts";
import { ALLOW_ID_BASE, CUSTOM_BLOCK_ID, CUSTOM_PARAMS_ID, type HidingExceptions, type SiteCosmetic } from "./shields.ts";

type Rule = chrome.declarativeNetRequest.Rule;

export type ListError = "address" | "known" | "fetch" | "format" | "size";

export interface FilterList {
  url: string;
  title: string;
  enabled: boolean;
  /** When the copy in use was downloaded. */
  updated: number;
  /** Days until the list asks to be downloaded again. */
  expires: number;
  filters: number;
  /** The last download failed, so an older copy is in use. */
  failed: boolean;
}

export interface CustomFilters {
  text: string;
  lists: FilterList[];
  /** Rules left out: over the browser's limits, or refused by it. */
  over: number;
}

export const MAX_TEXT = 1_000_000;
export const MAX_LIST = 20_000_000;
const MAX_LISTS = 30;
const DAY_MS = 86_400_000;

/** What the browser takes from one extension, less a few rules for Orbit's own use. */
export const RULE_LIMITS = { all: 29_900, unsafe: 4_900, regex: 990 };

/** The address of a list, or null. Lists decide what is blocked, so only secure addresses count. */
export function listAddress(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" || url.username || url.password) return null;
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

const count = (raw: unknown, fallback = 0) => (typeof raw === "number" && Number.isFinite(raw) && raw >= 0 ? raw : fallback);

export function sanitizeCustom(raw: unknown): CustomFilters {
  const source = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof CustomFilters, unknown>>;
  const lists = new Map<string, FilterList>();
  for (const entry of Array.isArray(source.lists) ? (source.lists as Array<Partial<Record<keyof FilterList, unknown>> | null>) : []) {
    const url = listAddress(entry?.url);
    if (!entry || !url || lists.size >= MAX_LISTS) continue;
    lists.set(url, {
      url,
      title: typeof entry.title === "string" && entry.title ? entry.title.slice(0, 120) : new URL(url).hostname,
      enabled: entry.enabled !== false,
      updated: count(entry.updated),
      expires: Math.min(14, Math.max(1, count(entry.expires, 4))),
      filters: count(entry.filters),
      failed: entry.failed === true,
    });
  }
  return { text: typeof source.text === "string" ? source.text.slice(0, MAX_TEXT) : "", lists: [...lists.values()], over: count(source.over) };
}

/** Whether a list is old enough to download again. */
export function isDue(list: FilterList, now: number): boolean {
  return list.enabled && now - list.updated >= list.expires * DAY_MS;
}

const HOSTS_LINE = /^(?:0\.0\.0\.0|127\.0\.0\.1|::1?)\s+(\S+)\s*(?:#.*)?$/;
const LOCAL_NAMES = new Set(["localhost", "localhost.localdomain", "local", "broadcasthost", "0.0.0.0"]);

/** Brings a list to one form: hosts file lines and bare hostnames block that host. */
export function normalizeList(text: string): string {
  return preprocess(text)
    .split("\n")
    .flatMap((raw) => {
      const line = raw.trim();
      if (!line || line === "#" || /^#\s/.test(line)) return [];
      const name = HOSTS_LINE.exec(line)?.[1] ?? (/^[\w-]+(\.[\w-]+)+$/.test(line) ? line : null);
      if (!name) return [line];
      const host = hostToAscii(name.toLowerCase());
      return host.includes(".") && !LOCAL_NAMES.has(host) ? [`||${host}^`] : [];
    })
    .join("\n");
}

/** What a list says about itself in its first lines. */
export function listHeader(text: string): { title: string | null; expires: number } {
  const head = text.slice(0, 4000).split(/\r?\n/).filter((line) => /^[!#]/.test(line));
  const field = (name: string) => head.map((line) => new RegExp(`^[!#]\\s*${name}:\\s*(.+)$`, "i").exec(line)?.[1]?.trim()).find(Boolean);
  const [, amount, unit] = /^(\d+)\s*(h|d)?/i.exec(field("expires") ?? "") ?? [];
  const days = amount ? Number(amount) / (unit?.toLowerCase() === "h" ? 24 : 1) : 4;
  return { title: field("title") ?? null, expires: Math.min(14, Math.max(1, days)) };
}

/** Filters in one text that Orbit can use. */
export function countFilters(text: string): number {
  const { hide, unhide, style } = compileCosmetic([text], { anySelector: true }).stats;
  return compileFilters([text]).stats.compiled + compileParams([text]).stats.compiled + hide + unhide + style;
}

function supported(line: string): boolean {
  const texts = [line];
  if (/[$,]badfilter(,|$)/.test(line) || countFilters(line) > 0) return true;
  const popups = compilePopups(texts);
  const hiding = compileHidingExceptions(texts);
  return popups.hosts.length + popups.patterns.length + Object.keys(popups.scoped).length + hiding.generic.length + hiding.specific.length > 0;
}

/** Lines of a person's own text that have no equivalent in the browser's rule engine. */
export function unsupportedFilters(text: string): string[] {
  return normalizeList(text)
    .split("\n")
    .filter((line) => line && !line.startsWith("!") && !line.startsWith("[") && !supported(line));
}

export interface CompiledFilters {
  rules: Rule[];
  over: number;
  generic: string[];
  sites: Record<string, SiteCosmetic>;
  exceptions: HidingExceptions;
  popups: PopupRules;
}

const SAFE_ACTIONS = new Set(["block", "allow", "allowAllRequests", "upgradeScheme"]);

/** Keeps the rules the browser has room for, first come first served, and numbers them. */
export function fitRules(rules: readonly Rule[], limits = RULE_LIMITS): { rules: Rule[]; over: number } {
  const used = { all: 0, unsafe: 0, regex: 0 };
  const next = { block: CUSTOM_BLOCK_ID, params: CUSTOM_PARAMS_ID, allow: ALLOW_ID_BASE };
  const kept: Rule[] = [];
  for (const rule of rules) {
    const unsafe = SAFE_ACTIONS.has(rule.action.type) ? 0 : 1;
    const regex = rule.condition.regexFilter ? 1 : 0;
    if (used.all + 1 > limits.all || used.unsafe + unsafe > limits.unsafe || used.regex + regex > limits.regex) continue;
    used.all++;
    used.unsafe += unsafe;
    used.regex += regex;
    const kind = rule.action.type.startsWith("allow") ? "allow" : rule.action.redirect?.transform ? "params" : "block";
    kept.push({ ...rule, id: next[kind]++ });
  }
  return { rules: kept, over: rules.length - kept.length };
}

/**
 * Compiles a person's own filters and their lists. Their own come first, so they always fit, and
 * their `badfilter` lines also switch off filters in the lists. A site they block outright does not
 * open as a page either. |known| holds selectors Orbit already hides on every site.
 */
export function compileCustom(own: string, lists: readonly string[], known: ReadonlySet<string> = new Set()): CompiledFilters {
  const disabling = own.split("\n").filter((line) => /[$,]badfilter(,|$)/.test(line));
  const others = lists.length ? [...lists, disabling.join("\n")] : [];
  const all = [own, ...lists];
  const { generic, shards } = compileCosmetic(all, { anySelector: true });
  const sites: Record<string, SiteCosmetic> = {};
  for (const [host, { hide, show, style }] of shards.flatMap((shard) => Object.entries(shard))) {
    sites[host] = { hide: (hide ?? []).filter(isSelector), show: (show ?? []).filter(isSelector), style: (style ?? []).filter(([selector]) => isSelector(selector)) };
  }
  return {
    ...fitRules([compileFilters([own]), compilePages([own]), compileParams([own]), compileFilters(others), compileParams(others)].flatMap(({ rules }) => rules)),
    generic: generic.filter((selector) => isSelector(selector) && !known.has(selector)),
    sites,
    exceptions: compileHidingExceptions(all),
    popups: compilePopups(all),
  };
}
