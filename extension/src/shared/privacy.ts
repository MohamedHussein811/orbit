// Privacy choices, normalized on read so bad data falls back to the protective default.

import { SEARCH_ENGINE_IDS, type SearchEngine } from "./settings.ts";

export const FINGERPRINT_LEVELS = ["off", "standard", "strict"] as const;
export type FingerprintLevel = (typeof FINGERPRINT_LEVELS)[number];

export const WEBRTC_POLICIES = ["default_public_interface_only", "disable_non_proxied_udp", "default"] as const;
export type WebRtcPolicy = (typeof WEBRTC_POLICIES)[number];

export const CLEARABLE_DATA = ["cookies", "cache", "history", "downloads", "formData"] as const;
export type ClearableData = (typeof CLEARABLE_DATA)[number];

/** Allowed values for automatic history cleanup, in days. Zero keeps history until it is deleted by hand. */
export const HISTORY_DAYS = [0, 7, 30, 90, 365] as const;

/** Filter lists the person can turn on (rules/optional), and "shorts", which is Orbit's own. */
export const OPTIONAL_LISTS = ["cookies", "newsletters", "annoyances", "social", "chat", "ai", "shorts", "params"] as const;
export type OptionalList = (typeof OPTIONAL_LISTS)[number];

/** Networks whose sign-in buttons and embedded posts can be blocked on other sites. */
export const SOCIAL_NETWORKS = ["facebook", "x", "linkedin"] as const;
export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number];

export interface PrivacySettings {
  version: 1;
  fingerprinting: FingerprintLevel;
  webrtc: WebRtcPolicy;
  clearOnStart: ClearableData[];
  historyDays: number;
  checkUpdates: boolean;
  /** Blocks known dangerous sites with the threat lists (Orbit's Safe Browsing). */
  threats: boolean;
  optional: OptionalList[];
  blockedSocial: SocialNetwork[];
  /** Opens the publisher's page instead of its AMP copy. */
  leaveAmp: boolean;
  /** Opens the page a known tracking redirect leads to without contacting the tracker. */
  directLinks: boolean;
  /** Warns before a known tracking site opens as a page. */
  warnTracking: boolean;
  /** Takes tracking parameters out of an address a page copies. */
  cleanCopied: boolean;
  /** Keeps pages out of Microsoft Recall, on Windows. */
  blockRecall: boolean;
  /** Search engine of private windows; "default" is the one other windows use. */
  privateSearch: SearchEngine;
  /** Offers saved passwords, addresses, cards and form entries in private windows. */
  privateAutofill: boolean;
  /** Hides the elements picked in normal windows in private windows too. */
  privateHides: boolean;
  /** Shows how many items Shields blocked on its button. */
  showCount: boolean;
  /** Offers to look for a saved copy when a page is missing. */
  offerArchive: boolean;
}

export function defaultPrivacy(): PrivacySettings {
  return { version: 1, fingerprinting: "standard", webrtc: "default_public_interface_only", clearOnStart: [], historyDays: 0, checkUpdates: true, threats: true, optional: [], blockedSocial: [], leaveAmp: true, directLinks: true, warnTracking: false, cleanCopied: true, blockRecall: true, privateSearch: "default", privateAutofill: true, privateHides: true, showCount: true, offerArchive: true };
}

/** The known items of a stored list, each once and in their usual order. */
function listed<T extends string>(known: readonly T[], raw: unknown): T[] {
  return Array.isArray(raw) ? known.filter((item) => raw.includes(item)) : [];
}

export function sanitizePrivacy(raw: unknown): PrivacySettings {
  const source = (raw ?? {}) as Partial<PrivacySettings>;
  const defaults = defaultPrivacy();
  return {
    version: 1,
    fingerprinting: FINGERPRINT_LEVELS.includes(source.fingerprinting as FingerprintLevel) ? (source.fingerprinting as FingerprintLevel) : defaults.fingerprinting,
    webrtc: WEBRTC_POLICIES.includes(source.webrtc as WebRtcPolicy) ? (source.webrtc as WebRtcPolicy) : defaults.webrtc,
    clearOnStart: listed(CLEARABLE_DATA, source.clearOnStart),
    historyDays: (HISTORY_DAYS as readonly number[]).includes(source.historyDays as number) ? (source.historyDays as number) : 0,
    checkUpdates: source.checkUpdates !== false,
    threats: source.threats !== false,
    optional: listed(OPTIONAL_LISTS, source.optional),
    blockedSocial: listed(SOCIAL_NETWORKS, source.blockedSocial),
    leaveAmp: source.leaveAmp !== false,
    directLinks: source.directLinks !== false,
    warnTracking: source.warnTracking === true,
    cleanCopied: source.cleanCopied !== false,
    blockRecall: source.blockRecall !== false,
    privateSearch: SEARCH_ENGINE_IDS.includes(source.privateSearch as SearchEngine) ? (source.privateSearch as SearchEngine) : "default",
    privateAutofill: source.privateAutofill !== false,
    privateHides: source.privateHides !== false,
    showCount: source.showCount !== false,
    offerArchive: source.offerArchive !== false,
  };
}

/** Settings Orbit adds to the browser's privacy API. Another browser, or an older Orbit, lacks them. */
export interface OrbitWebsiteSettings {
  orbitDirectLinks: boolean;
  orbitHideLanguages: boolean;
  orbitBlockRecall: boolean;
  orbitCleanCopiedLinks: boolean;
  orbitPrivateSearchEngine: string;
  orbitPrivateAutofill: boolean;
}

type OrbitSettings = { [Name in keyof OrbitWebsiteSettings]?: chrome.types.ChromeSetting<OrbitWebsiteSettings[Name]> };

export function orbitWebsiteSettings(): OrbitSettings {
  return chrome.privacy.websites as typeof chrome.privacy.websites & OrbitSettings;
}

/** The options object for chrome.browsingData.remove. */
export function removalOptions(clear: readonly ClearableData[]): Record<string, boolean> {
  const options: Record<string, boolean> = {};
  for (const item of clear) {
    if (item === "cookies") {
      options.cookies = true;
      options.localStorage = true;
      options.indexedDB = true;
      options.serviceWorkers = true;
      options.cacheStorage = true;
      options.webSQL = true;
      options.fileSystems = true;
    } else {
      options[item] = true;
    }
  }
  return options;
}

export function historyCutoff(days: number, now: number): number | null {
  return days > 0 ? now - days * 86_400_000 : null;
}

/** Sites with Shields off keep their real values, so a site broken by protection can be fixed in one switch. */
export function excludeMatches(hosts: readonly string[]): string[] {
  return hosts.flatMap((host) => [`*://${host}/*`, `*://*.${host}/*`]);
}
