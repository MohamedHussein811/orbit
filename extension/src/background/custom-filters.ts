// Applies a person's own filters and the lists they subscribe to, and keeps those lists up to date.
// List texts and the compiled result are kept in the extension's cache storage.

import { compileCustom, countFilters, isDue, listAddress, listHeader, MAX_LIST, MAX_TEXT, normalizeList, sanitizeCustom, type CompiledFilters, type CustomFilters, type FilterList, type ListError } from "../shared/custom-filters.ts";
import { CUSTOM_BLOCK_ID, hostSuffixes, type SiteCosmetic } from "../shared/shields.ts";
import { siteWithin } from "../shared/site-options.ts";

export const LISTS_ALARM = "orbit-filter-lists";
const CHECK_PERIOD_MINUTES = 6 * 60;
const DOWNLOAD_MS = 30_000;
const MAX_INCLUDES = 20;
/** Rules the browser refuses one by one before the rest are given up. */
const MAX_REFUSED = 50;

const CACHE = "orbit-filter-lists";
/** Cache entries need a web address; this one can never be a list's. */
const COMPILED = "https://compiled.invalid/";

type Compiled = Omit<CompiledFilters, "rules" | "over">;
const NOTHING: Compiled = { generic: [], sites: {}, exceptions: { generic: [], specific: [] }, popups: { hosts: [], scoped: {}, patterns: [] } };

let compiled: Promise<Compiled> | null = null;
let work: Promise<unknown> = Promise.resolve();

function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const next = work.then(task, task);
  work = next.catch(() => {});
  return next;
}

export async function readCustom(): Promise<CustomFilters> {
  const { customFilters } = await chrome.storage.local.get("customFilters");
  return sanitizeCustom(customFilters);
}

/** Hiding rules, their exceptions and pop-up hosts of the custom filters. */
export function readCompiled(): Promise<Compiled> {
  compiled ??= caches
    .open(CACHE)
    .then((cache) => cache.match(COMPILED))
    .then((response) => (response ? (response.json() as Promise<Compiled>) : NOTHING))
    .catch(() => NOTHING);
  return compiled;
}

export async function customHides(host: string, genericOff: boolean): Promise<SiteCosmetic[]> {
  const { generic, sites, exceptions } = await readCompiled();
  if (siteWithin(host, exceptions.specific)) return [];
  const own = hostSuffixes(host).flatMap((suffix) => sites[suffix] ?? []);
  return genericOff || generic.length === 0 ? own : [{ hide: generic }, ...own];
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url, { cache: "no-cache", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(DOWNLOAD_MS) }).catch(() => null);
  if (!response?.ok || !response.url.startsWith("https:")) throw new Error("fetch" satisfies ListError);
  if (Number(response.headers.get("content-length") ?? 0) > MAX_LIST) throw new Error("size" satisfies ListError);
  const text = await response.text().catch(() => {
    throw new Error("fetch" satisfies ListError);
  });
  if (text.length > MAX_LIST) throw new Error("size" satisfies ListError);
  return text;
}

/** Downloads a list with the files it includes from its own site. */
async function download(url: string): Promise<{ text: string; title: string | null; expires: number }> {
  const main = await fetchText(url);
  if (/^\s*</.test(main)) throw new Error("format" satisfies ListError);
  const parts: string[] = [];
  let included = 0;
  for (const line of main.split(/\r?\n/)) {
    const name = /^!#include\s+(\S+)/.exec(line)?.[1];
    const target = name ? new URL(name, url) : null;
    if (!target) parts.push(line);
    else if (target.origin === new URL(url).origin && included++ < MAX_INCLUDES) parts.push(await fetchText(target.href));
  }
  return { text: normalizeList(parts.join("\n")), ...listHeader(main) };
}

/** Downloads a list and keeps its text. A failed download leaves the copy in use alone. */
async function refresh(list: FilterList): Promise<FilterList> {
  const { text, title, expires } = await download(list.url);
  const filters = countFilters(text);
  if (filters === 0) throw new Error("format" satisfies ListError);
  await (await caches.open(CACHE)).put(list.url, new Response(text));
  return { ...list, title: title ?? list.title, expires, filters, updated: Date.now(), failed: false };
}

const save = (custom: CustomFilters) => chrome.storage.local.set({ customFilters: custom });

/** Selectors the built-in lists already hide on every site. */
async function builtInSelectors(): Promise<Set<string>> {
  const css = await fetch(chrome.runtime.getURL("rules/cosmetic-generic.css")).then((response) => response.text());
  return new Set(css.split("\n").map((line) => line.slice(0, line.lastIndexOf("{"))));
}

async function withoutRefusedPatterns(rules: chrome.declarativeNetRequest.Rule[]): Promise<chrome.declarativeNetRequest.Rule[]> {
  const fine = await Promise.all(
    rules.map(async ({ condition: { regexFilter, isUrlFilterCaseSensitive } }) => !regexFilter || (await chrome.declarativeNetRequest.isRegexSupported({ regex: regexFilter, isCaseSensitive: isUrlFilterCaseSensitive === true })).isSupported),
  );
  return rules.filter((_, n) => fine[n]);
}

/** Replaces the rules of the custom filters. One rule the browser refuses would stop them all, so it
 * is taken out by the number the browser names. */
async function replaceRules(rules: chrome.declarativeNetRequest.Rule[]): Promise<number> {
  const removeRuleIds = (await chrome.declarativeNetRequest.getDynamicRules()).map((rule) => rule.id).filter((id) => id >= CUSTOM_BLOCK_ID);
  let left = await withoutRefusedPatterns(rules);
  for (let refused = 0; ; refused++) {
    try {
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: left });
      return rules.length - left.length;
    } catch (error) {
      const id = Number(/rule with id (\d+)/i.exec(String(error))?.[1]);
      if (!id || refused >= MAX_REFUSED) throw error;
      left = left.filter((rule) => rule.id !== id);
    }
  }
}

/** Compiles everything that is switched on and hands it to the browser. */
async function apply(custom: CustomFilters): Promise<void> {
  const cache = await caches.open(CACHE);
  const texts: string[] = [];
  for (const list of custom.lists.filter((entry) => entry.enabled)) {
    let response = await cache.match(list.url);
    if (!response) {
      Object.assign(list, await refresh(list).catch(() => ({ failed: true })));
      response = await cache.match(list.url);
    }
    if (response) texts.push(await response.text());
  }
  const own = normalizeList(custom.text);
  const { rules, over, ...rest } = compileCustom(own, texts, own || texts.length ? await builtInSelectors() : undefined);
  const refused = await replaceRules(rules);
  await cache.put(COMPILED, new Response(JSON.stringify(rest)));
  compiled = Promise.resolve(rest);
  await save({ ...custom, over: over + refused });
  if (custom.lists.length) await chrome.alarms.create(LISTS_ALARM, { delayInMinutes: CHECK_PERIOD_MINUTES, periodInMinutes: CHECK_PERIOD_MINUTES });
  else await chrome.alarms.clear(LISTS_ALARM);
}

/** Applies the stored filters again, for an extension update that compiles them differently. */
export function reapplyCustom(): Promise<void> {
  return inTurn(async () => {
    const custom = await readCustom();
    if (custom.text || custom.lists.length) await apply(custom);
  });
}

export function setCustomText(text: string): Promise<void> {
  if (text.length > MAX_TEXT) return Promise.reject(new Error("size" satisfies ListError));
  return inTurn(async () => apply({ ...(await readCustom()), text }));
}

export function addList(address: string): Promise<void> {
  return inTurn(async () => {
    const custom = await readCustom();
    const url = listAddress(address);
    if (!url) throw new Error("address" satisfies ListError);
    if (custom.lists.some((list) => list.url === url)) throw new Error("known" satisfies ListError);
    const [entry] = sanitizeCustom({ lists: [{ url }] }).lists;
    await apply({ ...custom, lists: [...custom.lists, await refresh(entry!)] });
  });
}

export function changeList(url: string, change: "on" | "off" | "remove"): Promise<void> {
  return inTurn(async () => {
    const custom = await readCustom();
    if (change === "remove") await (await caches.open(CACHE)).delete(url);
    await apply({ ...custom, lists: change === "remove" ? custom.lists.filter((list) => list.url !== url) : custom.lists.map((list) => (list.url === url ? { ...list, enabled: change === "on" } : list)) });
  });
}

/** Downloads the lists that are due, or all of them. Returns whether anything changed. */
export function updateLists(all: boolean): Promise<boolean> {
  return inTurn(async () => {
    const custom = await readCustom();
    const wanted = custom.lists.filter((list) => list.enabled && (all || isDue(list, Date.now())));
    if (wanted.length === 0) return false;
    const lists = await Promise.all(custom.lists.map((list) => (wanted.includes(list) ? refresh(list).catch(() => ({ ...list, failed: true })) : list)));
    await apply({ ...custom, lists });
    return true;
  });
}
