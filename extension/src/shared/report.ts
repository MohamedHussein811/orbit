// "Report a broken site": opens a new issue on Orbit's GitHub page, filled in for the person to read
// and change. Nothing is sent before they submit it there. Only the site's name is included, never
// the page's full address.

import type { SiteOptions } from "./site-options.ts";

const NEW_ISSUE = "https://github.com/MohamedHussein811/orbit/issues/new";

export interface SiteReport {
  host: string;
  version: string;
  os: string;
  shieldsOn: boolean;
  options: SiteOptions;
  /** Extra lists and social blocks the person turned on. */
  extras: readonly string[];
}

export function reportUrl({ host, version, os, shieldsOn, options, extras }: SiteReport): string {
  const body = [
    "**What is broken?**",
    "",
    "",
    "**Does it work with Shields off for this site?**",
    "",
    "",
    "---",
    `Site: ${host}`,
    `Orbit: ${version} (${os})`,
    `Shields: ${shieldsOn ? "on" : "off"}`,
    ...(shieldsOn ? [`Scripts: ${options.blockScripts ? "blocked" : "allowed"}`, `Cookies: ${options.cookies}`, `Fingerprinting: ${options.fingerprinting}`] : []),
    `Extra lists: ${extras.length ? extras.join(", ") : "none"}`,
  ].join("\n");
  return `${NEW_ISSUE}?${new URLSearchParams({ title: `Broken site: ${host}`, body })}`;
}
