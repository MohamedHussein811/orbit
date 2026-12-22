// Sites the person asked Orbit to forget. A choice covers the site and its subdomains.

import { hostSuffixes, normalizeHosts } from "./shields.ts";

/** The name a choice is kept under: www.site.example and site.example are one site. */
export function forgetName(host: string): string {
  return host.replace(/^www\.(?=.+\..)/, "");
}

/** The chosen site this host belongs to, or null. */
export function forgottenSite(host: string, sites: readonly string[]): string | null {
  return [host, ...hostSuffixes(host)].find((suffix) => sites.includes(suffix)) ?? null;
}

/** Chosen sites by the web addresses their data is under. */
export type ForgetOrigins = Record<string, string[]>;

export function sanitizeOrigins(raw: unknown): ForgetOrigins {
  const out: ForgetOrigins = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [site, origins] of Object.entries(raw)) {
    if (normalizeHosts([site]).length === 0 || !Array.isArray(origins)) continue;
    out[site] = origins.filter((origin): origin is string => typeof origin === "string" && /^https?:\/\/[^/]+$/.test(origin));
  }
  return out;
}

/** Everything to clear for a site: the addresses it was seen under and its usual ones. */
export function originsOf(site: string, seen: readonly string[] = []): string[] {
  const usual = [site, `www.${site}`].flatMap((host) => [`https://${host}`, `http://${host}`]);
  return [...new Set([...seen, ...usual])];
}

/** Sites that were open in the closed tab and in no other. */
export function closedSites(closed: readonly string[], stillOpen: Iterable<readonly string[]>): string[] {
  const open = new Set([...stillOpen].flat());
  return closed.filter((site) => !open.has(site));
}
