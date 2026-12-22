// Elements the person chose to hide with the element picker, by site.

import { forgetName } from "./forget.ts";
import { hostSuffixes, normalizeHosts } from "./shields.ts";

export type SiteHides = Record<string, string[]>;

const MAX_PER_SITE = 200;

/** A selector that cannot end its own rule or start another. */
export function isSelector(raw: unknown): raw is string {
  return typeof raw === "string" && raw.length > 0 && raw.length <= 600 && !/[{}@<\n\r]|\/\*/.test(raw);
}

export function sanitizeHides(raw: unknown): SiteHides {
  if (!raw || typeof raw !== "object") return {};
  return Object.fromEntries(
    Object.entries(raw)
      .filter(([host, selectors]) => normalizeHosts([host])[0] === host && Array.isArray(selectors))
      .map(([host, selectors]): [string, string[]] => [host, [...new Set((selectors as unknown[]).filter(isSelector))].slice(0, MAX_PER_SITE)])
      .filter(([, selectors]) => selectors.length > 0),
  );
}

/** A choice covers the site and its subdomains. */
export function hidesFor(host: string, map: SiteHides): string[] {
  return [...new Set([host, ...hostSuffixes(host)])].flatMap((suffix) => map[suffix] ?? []);
}

export function withHide(map: SiteHides, host: string, selector: string): SiteHides {
  const site = forgetName(host);
  return sanitizeHides({ ...map, [site]: [...(map[site] ?? []), selector] });
}

/** Removes one selector of a listed site, or everything that applies to |host|. */
export function withoutHides(map: SiteHides, host: string, selector?: string): SiteHides {
  const gone = new Set([host, ...hostSuffixes(host)]);
  return sanitizeHides(
    Object.fromEntries(Object.entries(map).map(([site, selectors]) => [site, selector === undefined ? (gone.has(site) ? [] : selectors) : site === host ? selectors.filter((other) => other !== selector) : selectors])),
  );
}
