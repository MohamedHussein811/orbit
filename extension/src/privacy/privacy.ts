// Orbit's privacy page: choices the browser's own settings do not offer, and links to those it does.

import { h } from "../newtab/dom.ts";
import { sanitizeCustom, unsupportedFilters, type CustomFilters } from "../shared/custom-filters.ts";
import { sanitizeHides } from "../shared/hides.ts";
import { localizePage, t } from "../shared/i18n.ts";
import { CLEARABLE_DATA, HISTORY_DAYS, orbitWebsiteSettings, sanitizePrivacy, SOCIAL_NETWORKS, type ClearableData, type FingerprintLevel, type OptionalList, type PrivacySettings, type SocialNetwork, type WebRtcPolicy } from "../shared/privacy.ts";
import { ENGINE_NAMES, resolveTheme, SEARCH_ENGINE_IDS, type SearchEngine } from "../shared/settings.ts";
import { normalizeHosts, type Message } from "../shared/shields.ts";
import { CATEGORIES, recap, sanitizeStats } from "../shared/stats.ts";
import { NO_OPTIONS, sanitizeSiteOptions, type SiteOptions } from "../shared/site-options.ts";

const page = document.getElementById("page")!;
const locale = () => chrome.i18n.getUILanguage();

const FINGERPRINT_CHOICES: Array<{ value: FingerprintLevel; label: string; detail: string }> = [
  { value: "standard", label: "fpStandard", detail: "fpStandardDetail" },
  { value: "strict", label: "fpStrict", detail: "fpStrictDetail" },
  { value: "off", label: "fpOff", detail: "fpOffDetail" },
];

const WEBRTC_CHOICES: Array<{ value: WebRtcPolicy; label: string; detail: string }> = [
  { value: "default_public_interface_only", label: "rtcHide", detail: "rtcHideDetail" },
  { value: "disable_non_proxied_udp", label: "rtcProxy", detail: "rtcProxyDetail" },
  { value: "default", label: "rtcDefault", detail: "rtcDefaultDetail" },
];

const CLEAR_LABELS: Record<ClearableData, string> = {
  cookies: "clearCookies",
  cache: "clearCache",
  history: "clearHistory",
  downloads: "clearDownloads",
  formData: "clearFormData",
};

const OPTIONAL_CHOICES: ReadonlyArray<[OptionalList, string, string?]> = [
  ["cookies", "optionalCookies", "optionalCookiesDetail"],
  ["newsletters", "optionalNewsletters"],
  ["annoyances", "optionalAnnoyances", "optionalAnnoyancesDetail"],
  ["social", "optionalSocial"],
  ["chat", "optionalChat"],
  ["ai", "optionalAi", "optionalAiDetail"],
  ["shorts", "optionalShorts"],
  ["params", "optionalParams", "optionalParamsDetail"],
];

const LIST_ERRORS: Record<string, string> = { address: "customErrorAddress", known: "customErrorKnown", fetch: "customErrorFetch", format: "customErrorFormat", size: "customErrorSize" };

/** Unsupported filters shown by name; the rest are only counted. */
const SHOWN_UNSUPPORTED = 5;

const SOCIAL_LABELS: Record<SocialNetwork, string> = { facebook: "socialFacebook", x: "socialX", linkedin: "socialLinkedin" };

function describeOptions({ blockScripts, cookies, fingerprinting }: SiteOptions): string {
  return [
    ...(blockScripts ? [t("scriptsBlocked")] : []),
    ...(cookies === "default" ? [] : [t("cookiesAre", t(cookies === "allow" ? "cookiesAllow" : "cookiesBlock"))]),
    ...(fingerprinting === "default" ? [] : [t("fingerprintingIs", t({ off: "fpOff", standard: "fpStandard", strict: "fpStrict" }[fingerprinting]))]),
  ].join(" · ");
}

function historyLabel(days: number): string {
  if (days === 0) return t("historyKeep");
  if (days === 365) return t("historyYear");
  return t("historyDays", days.toLocaleString(locale()));
}

function radioGroup<T extends string | number>(name: string, label: string, choices: Array<{ value: T; label: string; detail?: string }>, current: T, onChange: (value: T) => void): HTMLElement {
  return h(
    "div",
    { class: "choices", role: "radiogroup", "aria-label": label },
    ...choices.map((choice) =>
      h(
        "label",
        { class: "choice" },
        h("input", { type: "radio", name, value: String(choice.value), checked: choice.value === current, onchange: () => onChange(choice.value) }),
        h("span", { class: "choice-text" }, h("span", { class: "choice-label" }, choice.label), choice.detail ? h("small", {}, choice.detail) : null),
      ),
    ),
  );
}

function checkbox(name: string, label: string, checked: boolean, onChange: (checked: boolean) => void): HTMLElement {
  const box = h("input", { type: "checkbox", name, checked, onchange: () => onChange(box.checked) });
  return h("div", { class: "choices" }, h("label", { class: "choice" }, box, h("span", { class: "choice-label" }, label)));
}

function checkboxes<T extends string>(group: string, items: ReadonlyArray<{ value: T; label: string; detail?: string }>, chosen: readonly T[], onChange: (chosen: T[]) => void): HTMLElement {
  let current = [...chosen];
  return h(
    "div",
    { class: "choices" },
    ...items.map(({ value, label, detail }) => {
      const box = h("input", {
        type: "checkbox",
        name: `${group}-${value}`,
        checked: current.includes(value),
        onchange: () => {
          current = box.checked ? [...current, value] : current.filter((other) => other !== value);
          onChange(current);
        },
      });
      return h("label", { class: "choice" }, box, h("span", { class: "choice-text" }, h("span", { class: "choice-label" }, label), detail ? h("small", {}, detail) : null));
    }),
  );
}

async function save(settings: PrivacySettings): Promise<void> {
  const message: Message = { type: "set-privacy", settings };
  await chrome.runtime.sendMessage(message);
}

function section(title: string, description: string | null, ...content: HTMLElement[]): HTMLElement {
  return h("section", { class: "pane setting" }, h("h2", {}, title), description ? h("p", { class: "setting-detail" }, description) : null, ...content);
}

function browserLink(url: string, label: string): HTMLElement {
  return h("button", { type: "button", class: "row-link", onclick: () => void chrome.tabs.create({ url }) }, h("span", {}, label), h("span", { class: "chevron", "aria-hidden": "true" }));
}

const dateOf = (key: string) => new Date(`${key.length === 7 ? `${key}-01` : key}T12:00:00`);

function recapSection(stats: unknown): HTMLElement {
  const now = Date.now();
  const { total, counts, since, perDay, busiest, months } = recap(sanitizeStats(stats, now), now);
  const number = (value: number) => value.toLocaleString(locale());
  const largest = Math.max(1, ...months.map((month) => month.total));
  const pane = section(
    t("recapTitle"),
    t("recapDetail"),
    h("p", { class: "recap-total" }, h("strong", {}, number(total)), " ", t("recapSince", new Date(since).toLocaleDateString(locale(), { year: "numeric", month: "long", day: "numeric" }))),
    h("dl", { class: "recap-counts" }, ...CATEGORIES.map((category) => h("div", {}, h("dt", {}, t(category)), h("dd", {}, number(counts[category]))))),
    ...(total > 0 ? [h("p", { class: "notice" }, [t("recapPerDay", number(perDay)), ...(busiest ? [t("recapBusiest", dateOf(busiest.day).toLocaleDateString(locale(), { year: "numeric", month: "long", day: "numeric" }), number(busiest.total))] : [])].join(" "))] : []),
    ...(months.length > 1
      ? [
          h(
            "ol",
            { class: "recap-months" },
            ...months.map(({ month, total: blocked }) => {
              const fill = h("span", { class: "recap-fill" });
              fill.style.setProperty("--share", `${(blocked / largest) * 100}%`);
              return h("li", {}, h("span", {}, dateOf(month).toLocaleDateString(locale(), { year: "numeric", month: "long" })), h("span", { class: "recap-track", "aria-hidden": "true" }, fill), h("span", { class: "recap-number" }, number(blocked)));
            }),
          ),
        ]
      : []),
  );
  pane.id = "recap";
  return pane;
}

/** Shows |status| while a change is applied, then the page again, or why the change failed. */
async function applyCustom(message: Message, status: HTMLElement, controls: ReadonlyArray<HTMLButtonElement | HTMLInputElement>): Promise<void> {
  for (const control of controls) control.disabled = true;
  status.textContent = t("customWorking");
  const reply = (await chrome.runtime.sendMessage(message).catch((error: Error) => ({ error: error.message }))) as { error?: string } | undefined;
  if (reply?.error) {
    status.textContent = t(LIST_ERRORS[reply.error] ?? "customErrorOther");
    for (const control of controls) control.disabled = false;
    return;
  }
  await drawCustom();
}

function ownFilters(custom: CustomFilters): HTMLElement[] {
  const text = h("textarea", { id: "custom-text", class: "filter-text", dir: "ltr", rows: 6, "aria-label": t("customOwn"), placeholder: "||ads.example.com^\nexample.com##.banner" });
  text.value = custom.text;
  text.spellcheck = false;
  const status = h("p", { class: "notice", role: "status" });
  const unsupported = unsupportedFilters(custom.text);
  const saveButton = h("button", { type: "button", id: "custom-save", class: "button", onclick: () => void applyCustom({ type: "set-custom-text", text: text.value }, status, [saveButton]) }, t("save"));
  return [
    h("h3", {}, t("customOwn")),
    text,
    ...(unsupported.length
      ? [
          h("p", { class: "notice" }, t("customUnsupported", unsupported.length.toLocaleString(locale()))),
          h("ul", { class: "filter-lines", dir: "ltr" }, ...unsupported.slice(0, SHOWN_UNSUPPORTED).map((line) => h("li", {}, h("code", {}, line)))),
        ]
      : []),
    h("div", { class: "form-row" }, saveButton, status),
  ];
}

function subscribedLists(custom: CustomFilters): HTMLElement[] {
  const status = h("p", { class: "notice", role: "status" });
  const address = h("input", { type: "url", id: "list-address", dir: "ltr", "aria-label": t("customAddress"), placeholder: "https://" });
  const add = h("button", { type: "submit", class: "button" }, t("customAdd"));
  const form = h("form", { class: "form-row" }, address, add);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void applyCustom({ type: "add-filter-list", url: address.value }, status, [add, address]);
  });
  const update = h("button", { type: "button", class: "button quiet", onclick: () => void applyCustom({ type: "update-filter-lists" }, status, [update]) }, t("customUpdate"));
  const rows = custom.lists.map((list) => {
    const box = h("input", { type: "checkbox", checked: list.enabled, onchange: () => void applyCustom({ type: "change-filter-list", url: list.url, change: box.checked ? "on" : "off" }, status, [box]) });
    const remove = h("button", { type: "button", class: "button quiet", onclick: () => void applyCustom({ type: "change-filter-list", url: list.url, change: "remove" }, status, [remove]) }, t("customRemove"));
    const facts = [t("customFilters", list.filters.toLocaleString(locale())), t("customUpdated", new Date(list.updated).toLocaleDateString(locale(), { year: "numeric", month: "long", day: "numeric" })), ...(list.failed ? [t("customFailed")] : [])];
    return h(
      "div",
      { class: "site-row" },
      h("label", { class: "choice" }, box, h("span", { class: "choice-text" }, h("span", { class: "choice-label" }, h("bdi", {}, list.title)), h("small", { class: "list-address" }, h("bdi", { dir: "ltr" }, list.url)), h("small", {}, facts.join(" · ")))),
      remove,
    );
  });
  return [
    h("h3", {}, t("customLists")),
    h("p", { class: "setting-detail" }, t("customListsDetail")),
    ...(rows.length ? [h("div", { class: "site-list" }, ...rows)] : []),
    form,
    h("div", { class: "form-row" }, ...(rows.length ? [update] : []), status),
    ...(custom.over ? [h("p", { class: "notice" }, t("customOver", custom.over.toLocaleString(locale())))] : []),
  ];
}

const customSection = h("section", { class: "pane setting", id: "custom-filters" });

async function drawCustom(): Promise<void> {
  const { customFilters } = await chrome.storage.local.get("customFilters");
  const custom = sanitizeCustom(customFilters);
  customSection.replaceChildren(h("h2", {}, t("customTitle")), h("p", { class: "setting-detail" }, t("customDetail")), ...ownFilters(custom), ...subscribedLists(custom));
}

async function draw(): Promise<void> {
  const [stored, { privateSitesOff, privateSiteOptions }] = await Promise.all([chrome.storage.local.get(["privacy", "sitesOff", "forgetSites", "siteOptions", "siteHides", "stats"]), chrome.storage.session.get(["privateSitesOff", "privateSiteOptions"])]);
  let settings = sanitizePrivacy(stored.privacy);
  const sitesOff = [
    ...normalizeHosts(stored.sitesOff).map((host) => ({ host, incognito: false })),
    ...normalizeHosts(privateSitesOff).map((host) => ({ host, incognito: true })),
  ];
  const change = async (patch: Partial<PrivacySettings>) => {
    settings = sanitizePrivacy({ ...settings, ...patch });
    await save(settings);
  };

  const clearBoxes = checkboxes("clear", CLEARABLE_DATA.map((value) => ({ value, label: t(CLEAR_LABELS[value]) })), settings.clearOnStart, (clearOnStart) => void change({ clearOnStart }));

  const historyChoices = HISTORY_DAYS.map((days) => ({ value: days as number, label: historyLabel(days) }));

  const siteList = sitesOff.length
    ? h(
        "div",
        { class: "site-list" },
        ...sitesOff.map(({ host, incognito }) =>
          h(
            "div",
            { class: "site-row" },
            h("span", {}, h("bdi", { dir: "ltr" }, host), incognito ? h("small", { class: "site-private" }, t("sitesOffPrivate")) : null),
            h(
              "button",
              {
                type: "button",
                class: "button quiet",
                onclick: async () => {
                  const message: Message = { type: "set-shields", host, enabled: true, incognito };
                  await chrome.runtime.sendMessage(message);
                  await draw();
                },
              },
              t("turnShieldsOn"),
            ),
          ),
        ),
      )
    : h("p", { class: "notice" }, t("shieldsOnEverywhere"));

  const meta = await fetch(chrome.runtime.getURL("rules/meta.json")).then((res) => res.json());
  const lists = Object.values(meta.lists) as Array<{ name: string; license: string; homepage: string }>;
  const rulesTotal = Object.values(meta.rulesets as Record<string, { rules: number }>).reduce((total, ruleset) => total + ruleset.rules, 0);
  const updated = new Date(meta.generated).toLocaleDateString(locale(), { year: "numeric", month: "long", day: "numeric" });

  const safeBrowsing = section(
    t("safeBrowsingTitle"),
    t("safeBrowsingDetail"),
    radioGroup("threats", t("safeBrowsingTitle"), [
      { value: "on", label: t("safeBrowsingOn"), detail: t("safeBrowsingOnDetail") },
      { value: "off", label: t("safeBrowsingOff"), detail: t("safeBrowsingOffDetail") },
    ], settings.threats ? "on" : "off", (value) => void change({ threats: value === "on" })),
  );
  safeBrowsing.id = "safe-browsing";

  const sites = section(t("sitesOffTitle"), null, siteList);
  sites.id = "sites-off";

  const ownOptions = [
    ...Object.entries(sanitizeSiteOptions(stored.siteOptions)).map(([host, options]) => ({ host, options, incognito: false })),
    ...Object.entries(sanitizeSiteOptions(privateSiteOptions)).map(([host, options]) => ({ host, options, incognito: true })),
  ];
  const optionsList = ownOptions.length
    ? h(
        "div",
        { class: "site-list" },
        ...ownOptions.map(({ host, options, incognito }) =>
          h(
            "div",
            { class: "site-row" },
            h("span", {}, h("bdi", { dir: "ltr" }, host), h("small", { class: "site-private" }, [describeOptions(options), ...(incognito ? [t("sitesOffPrivate")] : [])].join(" · "))),
            h(
              "button",
              {
                type: "button",
                class: "button quiet",
                onclick: async () => {
                  const message: Message = { type: "set-site-options", host, options: NO_OPTIONS, incognito };
                  await chrome.runtime.sendMessage(message);
                  await draw();
                },
              },
              t("ownOptionsReset"),
            ),
          ),
        ),
      )
    : h("p", { class: "notice" }, t("ownOptionsNone"));

  const hidden = Object.entries(sanitizeHides(stored.siteHides)).flatMap(([host, selectors]) => selectors.map((selector) => ({ host, selector })));
  const hiddenList = hidden.length
    ? h(
        "div",
        { class: "site-list" },
        ...hidden.map(({ host, selector }) =>
          h(
            "div",
            { class: "site-row" },
            h("span", {}, h("bdi", { dir: "ltr" }, host), h("small", { class: "site-private", dir: "ltr" }, selector)),
            h(
              "button",
              {
                type: "button",
                class: "button quiet",
                onclick: async () => {
                  const message: Message = { type: "show-elements", host, selector, incognito: false };
                  await chrome.runtime.sendMessage(message);
                  await draw();
                },
              },
              t("hiddenShow"),
            ),
          ),
        ),
      )
    : h("p", { class: "notice" }, t("hiddenNone"));

  // Choices the browser carries out are shown only where it has the setting.
  const browser = orbitWebsiteSettings();
  const direct = [
    ...(browser.orbitDirectLinks ? [checkbox("directLinks", t("directOpen"), settings.directLinks, (checked) => void change({ directLinks: checked }))] : []),
    ...(browser.orbitCleanCopiedLinks ? [checkbox("cleanCopied", t("cleanCopied"), settings.cleanCopied, (checked) => void change({ cleanCopied: checked }))] : []),
    checkbox("warnTracking", t("warnTracking"), settings.warnTracking, (checked) => void change({ warnTracking: checked })),
  ];
  const onWindows = (await chrome.runtime.getPlatformInfo()).os === "win";
  const recall = section(t("recallTitle"), t("recallDetail"), checkbox("blockRecall", t("recallBlock"), settings.blockRecall, (checked) => void change({ blockRecall: checked })));
  const privateWindows = [
    ...(browser.orbitPrivateSearchEngine
      ? [h("h3", {}, t("privateSearchLabel")), radioGroup("privateSearch", t("privateSearchLabel"), SEARCH_ENGINE_IDS.map((value: SearchEngine) => ({ value, label: value === "default" ? t("privateSearchSame") : ENGINE_NAMES[value] })), settings.privateSearch, (value) => void change({ privateSearch: value }))]
      : []),
    ...(browser.orbitPrivateAutofill ? [checkbox("privateAutofill", t("privateAutofillLabel"), settings.privateAutofill, (checked) => void change({ privateAutofill: checked }))] : []),
  ];

  const forgotten = normalizeHosts(stored.forgetSites);
  const forgetList = forgotten.length
    ? h(
        "div",
        { class: "site-list" },
        ...forgotten.map((host) =>
          h(
            "div",
            { class: "site-row" },
            h("bdi", { dir: "ltr" }, host),
            h(
              "button",
              {
                type: "button",
                class: "button quiet",
                onclick: async () => {
                  const message: Message = { type: "set-forget", host, enabled: false };
                  await chrome.runtime.sendMessage(message);
                  await draw();
                },
              },
              t("forgetStop"),
            ),
          ),
        ),
      )
    : h("p", { class: "setting-detail" }, t("forgetNone"));

  await drawCustom();
  page.replaceChildren(
    h("header", { class: "page-head" }, h("img", { src: "../icons/orbit-48.png", alt: "", width: 40, height: 40 }), h("div", {}, h("h1", {}, t("privacyTitle")), h("p", { class: "notice" }, t("privacyIntro")))),
    safeBrowsing,
    section(t("fpTitle"), t("fpDetail"), radioGroup("fingerprinting", t("fpTitle"), FINGERPRINT_CHOICES.map((c) => ({ ...c, label: t(c.label), detail: t(c.detail) })), settings.fingerprinting, (value) => void change({ fingerprinting: value }))),
    section(t("rtcTitle"), t("rtcDetail"), radioGroup("webrtc", t("rtcTitle"), WEBRTC_CHOICES.map((c) => ({ ...c, label: t(c.label), detail: t(c.detail) })), settings.webrtc, (value) => void change({ webrtc: value }))),
    section(t("ampTitle"), t("ampDetail"), checkbox("leaveAmp", t("ampLeave"), settings.leaveAmp, (checked) => void change({ leaveAmp: checked }))),
    section(t("directTitle"), browser.orbitDirectLinks ? t("directDetail") : null, ...direct),
    ...(onWindows && browser.orbitBlockRecall ? [recall] : []),
    ...(privateWindows.length ? [section(t("privateTitle"), t("privateDetail"), ...privateWindows)] : []),
    section(t("optionalTitle"), t("optionalDetail"), checkboxes("optional", OPTIONAL_CHOICES.map(([value, label, detail]) => ({ value, label: t(label), ...(detail ? { detail: t(detail) } : {}) })), settings.optional, (optional) => void change({ optional }))),
    section(t("socialTitle"), t("socialDetail"), checkboxes("social", SOCIAL_NETWORKS.map((value) => ({ value, label: t(SOCIAL_LABELS[value]) })), settings.blockedSocial, (blockedSocial) => void change({ blockedSocial }))),
    customSection,
    section(t("clearTitle"), t("clearDetail"), clearBoxes),
    section(t("forgetTitle"), t("forgetDetail"), forgetList),
    section(t("historyTitle"), t("historyDetail"), radioGroup("historyDays", t("historyTitle"), historyChoices, settings.historyDays, (value) => void change({ historyDays: value }))),
    section(t("archiveTitle"), t("archiveDetail"), checkbox("offerArchive", t("archiveOffer"), settings.offerArchive, (checked) => void change({ offerArchive: checked }))),
    recapSection(stored.stats),
    section(t("countTitle"), null, checkbox("showCount", t("countShow"), settings.showCount, (checked) => void change({ showCount: checked }))),
    sites,
    section(t("ownOptionsTitle"), null, optionsList),
    section(t("hiddenTitle"), null, hiddenList, checkbox("privateHides", t("hiddenPrivate"), settings.privateHides, (checked) => void change({ privateHides: checked }))),
    section(
      t("updatesTitle"),
      t("updatesDetail"),
      checkbox("checkUpdates", t("updatesCheck"), settings.checkUpdates, (checked) => void change({ checkUpdates: checked })),
    ),
    section(
      t("listsTitle"),
      t("listsDetail", rulesTotal.toLocaleString(locale()), updated),
      h(
        "table",
        { class: "list-table" },
        h("thead", {}, h("tr", {}, h("th", {}, t("listName")), h("th", {}, t("listLicense")))),
        h("tbody", {}, ...lists.map((list) => h("tr", {}, h("td", {}, h("a", { href: list.homepage, dir: "auto" }, list.name)), h("td", { dir: "ltr" }, list.license)))),
      ),
    ),
    section(
      t("moreTitle"),
      null,
      h(
        "div",
        { class: "row-links" },
        browserLink("chrome://settings/security", t("moreDns")),
        browserLink("chrome://settings/cookies", t("moreCookies")),
        browserLink("chrome://settings/content", t("morePermissions")),
        browserLink("chrome://settings/clearBrowserData", t("moreClear")),
        browserLink("chrome://settings/importData", t("moreImport")),
        browserLink(chrome.runtime.getURL("welcome/welcome.html"), t("moreWelcome")),
      ),
    ),
  );
}

const prefersDark = matchMedia("(prefers-color-scheme: dark)");
const applyTheme = () => {
  document.documentElement.dataset.theme = resolveTheme(prefersDark.matches);
};
prefersDark.addEventListener("change", applyTheme);
applyTheme();
localizePage();
void draw().then(() => {
  const target = location.hash.length > 1 ? document.getElementById(location.hash.slice(1)) : null;
  target?.scrollIntoView({ block: "start" });
});
