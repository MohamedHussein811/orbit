// Applies the choices on Orbit's privacy page to the browser.

import { excludeMatches, historyCutoff, OPTIONAL_LISTS, orbitWebsiteSettings, removalOptions, sanitizePrivacy, SOCIAL_NETWORKS, type FingerprintLevel, type OptionalList, type PrivacySettings } from "../shared/privacy.ts";
import { readCompiled } from "./custom-filters.ts";
import { sitePattern, siteWithin } from "../shared/site-options.ts";
import { ENGINE_KEYWORDS } from "../shared/settings.ts";
import { planScripts, type ScriptSpec } from "../shared/content-scripts.ts";
import type { HidingExceptions } from "../shared/shields.ts";
import { sanitizeReader } from "../shared/reader.ts";

const SCRIPT_ID = "orbit-fingerprint";
const COSMETIC_ID = "orbit-cosmetic";
const YOUTUBE_ID = "orbit-youtube";
const PROMOS_ID = "orbit-promos";
const GOOGLE_PROMO_ID = "orbit-google-promo";
const AMP_ID = "orbit-amp";
const MISSING_ID = "orbit-missing";
const READER_ID = "orbit-reader";
type SiteLevels = Record<FingerprintLevel, string[]>;

const OPTIONAL_PREFIX = "orbit-optional-";
const YOUTUBE_MATCHES = ["*://youtube.com/*", "*://*.youtube.com/*", "*://*.youtube-nocookie.com/*"];
const SCRIPTLET_PREFIX = "orbit-scriptlets-";
const SCRIPTS_VERSION_KEY = "scriptsVersion";

export async function readPrivacy(): Promise<PrivacySettings> {
  const { privacy } = await chrome.storage.local.get("privacy");
  return sanitizePrivacy(privacy);
}

export async function applyWebRtc(settings: PrivacySettings): Promise<void> {
  await chrome.privacy.network.webRTCIPHandlingPolicy.set({ value: settings.webrtc as chrome.privacy.IPHandlingPolicy });
}

/** Applies the choices the browser itself carries out, through settings Orbit adds to its privacy API. */
export async function applyBrowserSettings(settings: PrivacySettings): Promise<void> {
  const websites = orbitWebsiteSettings();
  await websites.orbitDirectLinks?.set({ value: settings.directLinks });
  await websites.orbitHideLanguages?.set({ value: settings.fingerprinting !== "off" });
  await websites.orbitBlockRecall?.set({ value: settings.blockRecall });
  await websites.orbitCleanCopiedLinks?.set({ value: settings.cleanCopied });
  await websites.orbitPrivateSearchEngine?.set({ value: settings.privateSearch === "default" ? "" : ENGINE_KEYWORDS[settings.privateSearch] });
  await websites.orbitPrivateAutofill?.set({ value: settings.privateAutofill });
}

/** Turns the threat lists, the AMP rules, the optional lists and the social blocks on or off. */
export async function applyRulesets(settings: PrivacySettings): Promise<void> {
  const wanted: Record<string, boolean> = { threats: settings.threats, amp: settings.leaveAmp, "tracking-pages": settings.warnTracking };
  for (const list of OPTIONAL_LISTS) if (list !== "shorts") wanted[`optional-${list}`] = settings.optional.includes(list);
  for (const network of SOCIAL_NETWORKS) wanted[`social-${network}`] = settings.blockedSocial.includes(network);
  const enabled = await chrome.declarativeNetRequest.getEnabledRulesets();
  const changed = Object.keys(wanted).filter((id) => enabled.includes(id) !== wanted[id]);
  if (changed.length === 0) return;
  await chrome.declarativeNetRequest.updateEnabledRulesets({
    enableRulesetIds: changed.filter((id) => wanted[id]),
    disableRulesetIds: changed.filter((id) => !wanted[id]),
  });
}

/** Sites in |hostsOff| have Shields off, so they get their real values. Sites in |levels| have a
 * level of their own. */
function fingerprintScripts(settings: PrivacySettings, hostsOff: readonly string[], levels: SiteLevels): ScriptSpec[] {
  const script = (id: string, level: FingerprintLevel, matches: string[], except: readonly string[]): ScriptSpec => ({
    id,
    js: [`fingerprint/level-${level}.js`, "fingerprint/protect.js"],
    matches,
    excludeMatches: excludeMatches([...hostsOff, ...except]),
    allFrames: true,
    matchOriginAsFallback: true,
    runAt: "document_start",
    world: "MAIN",
  });
  const own = Object.values(levels).flat();
  const specs = settings.fingerprinting === "off" ? [] : [script(SCRIPT_ID, settings.fingerprinting, ["http://*/*", "https://*/*"], own)];
  for (const level of ["standard", "strict"] as const) {
    const sites = levels[level];
    if (sites.length === 0) continue;
    const others = own.filter((host) => !sites.includes(host) && siteWithin(host, sites));
    specs.push(script(`${SCRIPT_ID}-${level}`, level, sites.map(sitePattern), others));
  }
  return specs;
}

let hidingExceptions: Promise<HidingExceptions> | null = null;

/** Sites the lists keep hiding off, often because they test for ad blockers with decoy ads. */
export async function readHidingExceptions(): Promise<HidingExceptions> {
  hidingExceptions ??= fetch(chrome.runtime.getURL("rules/hiding-exceptions.json"))
    .then((response) => response.json() as Promise<HidingExceptions>)
    .catch(() => ({ generic: [], specific: [] }));
  const [{ generic, specific }, { exceptions }] = await Promise.all([hidingExceptions, readCompiled()]);
  return { generic: [...generic, ...exceptions.generic], specific: [...specific, ...exceptions.specific] };
}

/** Hides common ad elements everywhere except on sites with Shields off or a list exception. */
async function genericHidingScripts(hostsOff: readonly string[]): Promise<ScriptSpec[]> {
  const { generic } = await readHidingExceptions();
  return [
    {
      id: COSMETIC_ID,
      css: ["rules/cosmetic-generic.css"],
      matches: ["http://*/*", "https://*/*"],
      excludeMatches: excludeMatches([...hostsOff, ...generic]),
      allFrames: true,
      runAt: "document_start",
    },
  ];
}

/** YouTube ads and other browsers' promotions, which request blocking cannot reach. */
function siteFixScripts(hostsOff: readonly string[]): ScriptSpec[] {
  return [
    {
      id: YOUTUBE_ID,
      js: ["sites/youtube.js"],
      css: ["sites/youtube.css"],
      matches: YOUTUBE_MATCHES,
      excludeMatches: excludeMatches(hostsOff),
      allFrames: true,
      runAt: "document_start",
      world: "MAIN",
    },
    {
      id: PROMOS_ID,
      css: ["sites/promos.css"],
      matches: ["*://duckduckgo.com/*", "*://*.duckduckgo.com/*"],
      excludeMatches: excludeMatches(hostsOff),
      runAt: "document_start",
    },
    {
      id: GOOGLE_PROMO_ID,
      css: ["sites/google.css"],
      matches: ["http://*/*", "https://*/*"],
      excludeMatches: excludeMatches(hostsOff),
      runAt: "document_start",
    },
  ];
}

/** Opens the publisher's page from an AMP copy. */
function ampScripts(settings: PrivacySettings, hostsOff: readonly string[]): ScriptSpec[] {
  if (!settings.leaveAmp) return [];
  return [
    {
      id: AMP_ID,
      js: ["sites/amp.js"],
      matches: ["http://*/*", "https://*/*"],
      excludeMatches: excludeMatches(hostsOff),
      runAt: "document_start",
    },
  ];
}

/** Notices missing pages, for the offer of a saved copy. */
function missingScripts(settings: PrivacySettings): ScriptSpec[] {
  return settings.offerArchive ? [{ id: MISSING_ID, js: ["sites/missing.js"], matches: ["http://*/*", "https://*/*"], runAt: "document_end" }] : [];
}

/** Finds articles, for reader view that opens by itself. */
async function readerScripts(): Promise<ScriptSpec[]> {
  const { auto, except } = sanitizeReader((await chrome.storage.local.get("reader")).reader);
  if (!auto) return [];
  return [{ id: READER_ID, js: ["vendor/readability/Readability-readerable.js", "sites/reader-auto.js"], matches: ["http://*/*", "https://*/*"], excludeMatches: excludeMatches(except), runAt: "document_end" }];
}

/** Hiding rules for every site, by optional list, with the sites each leaves alone. */
type OptionalIndex = Partial<Record<OptionalList, { css: boolean; except: string[] }>>;

let optionalIndex: Promise<OptionalIndex> | null = null;

function readOptionalIndex(): Promise<OptionalIndex> {
  optionalIndex ??= fetch(chrome.runtime.getURL("rules/optional/index.json"))
    .then((response) => response.json() as Promise<OptionalIndex>)
    .catch(() => ({}));
  return optionalIndex;
}

async function optionalScripts(settings: PrivacySettings, hostsOff: readonly string[]): Promise<ScriptSpec[]> {
  if (settings.optional.length === 0) return [];
  const index = await readOptionalIndex();
  return settings.optional.flatMap((list) => {
    if (list !== "shorts" && !index[list]?.css) return [];
    return [
      {
        id: `${OPTIONAL_PREFIX}${list}`,
        css: [list === "shorts" ? "sites/shorts.css" : `rules/optional/${list}.css`],
        matches: list === "shorts" ? YOUTUBE_MATCHES : ["http://*/*", "https://*/*"],
        excludeMatches: excludeMatches([...hostsOff, ...(index[list]?.except ?? [])]),
        allFrames: true,
        runAt: "document_start",
      },
    ];
  });
}

interface ScriptletIndex {
  shards: Array<{ name: string; hosts?: string[]; everywhere?: boolean }>;
}

let scriptletIndex: Promise<ScriptletIndex | null> | null = null;

function readScriptletIndex(): Promise<ScriptletIndex | null> {
  scriptletIndex ??= fetch(chrome.runtime.getURL("rules/scriptlets/index.json"))
    .then((response) => response.json() as Promise<ScriptletIndex>)
    .catch(() => null);
  return scriptletIndex;
}

function hostMatches(host: string): string[] {
  if (!/^[a-z0-9.-]+$/.test(host)) return [];
  return /^\d+(\.\d+){3}$/.test(host) ? [`*://${host}/*`] : [`*://*.${host}/*`];
}

/** Scriptlets from the filter lists, each shard only on the sites it names. */
async function scriptletScripts(hostsOff: readonly string[]): Promise<ScriptSpec[]> {
  const index = await readScriptletIndex();
  if (!index) return [];
  return index.shards.flatMap((shard) => {
    const matches = [...new Set(shard.everywhere ? ["http://*/*", "https://*/*"] : (shard.hosts ?? []).flatMap(hostMatches))];
    if (matches.length === 0) return [];
    return [
      {
        id: `${SCRIPTLET_PREFIX}${shard.name}`,
        js: [`rules/scriptlets/${shard.name}.js`],
        matches,
        excludeMatches: excludeMatches(hostsOff),
        allFrames: true,
        matchOriginAsFallback: true,
        runAt: "document_start",
        world: "MAIN",
      },
    ];
  });
}

async function registerScripts(scripts: ScriptSpec[]): Promise<void> {
  if (scripts.length === 0) return;
  const register = (batch: ScriptSpec[]) => chrome.scripting.registerContentScripts(batch as chrome.scripting.RegisteredContentScript[]);
  try {
    await register(scripts);
  } catch {
    // One bad script fails the whole batch, so the rest still get registered one by one.
    for (const script of scripts) await register([script]).catch((error: unknown) => console.warn(`content script ${script.id}:`, error));
  }
}

/** Fingerprinting protection, cosmetic filtering, site fixes and scriptlets, registered with the
 * browser. A new extension version registers everything again, since the files may have changed. */
export async function applyContentScripts(settings: PrivacySettings, hostsOff: readonly string[], levels: SiteLevels): Promise<void> {
  const wanted = [...fingerprintScripts(settings, hostsOff, levels), ...(await genericHidingScripts(hostsOff)), ...siteFixScripts(hostsOff), ...ampScripts(settings, hostsOff), ...missingScripts(settings), ...(await readerScripts()), ...(await optionalScripts(settings, hostsOff)), ...(await scriptletScripts(hostsOff))];
  const version = chrome.runtime.getManifest().version;
  const [registered, stored] = await Promise.all([chrome.scripting.getRegisteredContentScripts(), chrome.storage.local.get(SCRIPTS_VERSION_KEY)]);
  const plan =
    stored[SCRIPTS_VERSION_KEY] === version
      ? planScripts(registered, wanted, () => true)
      : { unregister: registered.map((script) => script.id), update: [], register: wanted };
  if (plan.update.length) {
    try {
      await chrome.scripting.updateContentScripts(plan.update as chrome.scripting.RegisteredContentScript[]);
    } catch {
      const ids = new Set(plan.update.map((script) => script.id));
      plan.unregister.push(...ids);
      plan.register.push(...wanted.filter((script) => ids.has(script.id)));
    }
  }
  if (plan.unregister.length) await chrome.scripting.unregisterContentScripts({ ids: plan.unregister }).catch(() => {});
  await registerScripts(plan.register);
  if (stored[SCRIPTS_VERSION_KEY] !== version) await chrome.storage.local.set({ [SCRIPTS_VERSION_KEY]: version });
}

/** Runs once each time Orbit starts. */
export async function runStartupCleanup(settings: PrivacySettings): Promise<void> {
  if (settings.clearOnStart.length > 0) {
    await chrome.browsingData.remove({ since: 0 }, removalOptions(settings.clearOnStart));
  }
  const cutoff = historyCutoff(settings.historyDays, Date.now());
  if (cutoff !== null) {
    await chrome.history.deleteRange({ startTime: 0, endTime: cutoff });
  }
}
