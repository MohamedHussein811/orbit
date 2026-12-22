import { hidesFor, isSelector, sanitizeHides, withHide, withoutHides } from "../src/shared/hides.ts";
import { NO_OPTIONS, optionsFor, privateRules, regularRules, sanitizeSiteOptions, sitesByLevel, withOptions } from "../src/shared/site-options.ts";
import { reportUrl } from "../src/shared/report.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultLayout, moveWidget, sanitizeLayout, updateWidget } from "../src/shared/layout.ts";
import { currentItem, DEFAULT_ITEM, itemsIn, mediaTypeOf, NASA_BLACK_HOLE, playsVideo, sanitizeGallery, thumbnailOf } from "../src/shared/gallery.ts";
import { createNote, dropEmptyNotes, noteSummary, patchNote, sanitizeNotes, sortNotes, upsertNote } from "../src/shared/notes.ts";
import { AMP_RETURN_MS, AmpExits, publisherPage } from "../src/shared/amp.ts";
import { closedSites, forgetName, forgottenSite, originsOf, sanitizeOrigins } from "../src/shared/forget.ts";
import { excludeMatches, historyCutoff, removalOptions, sanitizePrivacy } from "../src/shared/privacy.ts";
import { engineForKeyword, resolveTheme, sanitizeSettings, searchUrl } from "../src/shared/settings.ts";
import { addBlockedHost, allowRule, ALLOW_ID_BASE, blockedList, categoryOfMatch, cosmeticCss, cosmeticShard, emptyBlockedHosts, hostSuffixes, MAX_BLOCKED_HOSTS, normalizeHosts, siteOf } from "../src/shared/shields.ts";
import { compileCustom, fitRules, isDue, listAddress, listHeader, normalizeList, sanitizeCustom, unsupportedFilters } from "../src/shared/custom-filters.ts";
import { addCount, dayKey, emptyStats, pruneStats, recap, sanitizeStats, summarize } from "../src/shared/stats.ts";
import { forecastUrl, geocodeUrl, weatherConditionKey, isFresh, parseForecast, parsePlaces, roundCoordinate, WEATHER_CACHE_MS } from "../src/shared/weather.ts";

const NOW = new Date(2026, 10, 9, 12).getTime();
const DAY = 86_400_000;

test("stats add up by period", () => {
  const stats = emptyStats(NOW);
  addCount(stats, "ads", 5, NOW);
  addCount(stats, "ads", 2, NOW - 3 * DAY);
  addCount(stats, "trackers", 7, NOW - 20 * DAY);
  addCount(stats, "threats", 1, NOW - 100 * DAY);
  assert.deepEqual(summarize(stats, "today", NOW), { ads: 5, trackers: 0, threats: 0 });
  assert.deepEqual(summarize(stats, "7d", NOW), { ads: 7, trackers: 0, threats: 0 });
  assert.deepEqual(summarize(stats, "30d", NOW), { ads: 7, trackers: 7, threats: 0 });
  assert.deepEqual(summarize(stats, "all", NOW), { ads: 7, trackers: 7, threats: 1 });
});

test("pruned days stay in the all-time total", () => {
  const stats = emptyStats(NOW);
  addCount(stats, "ads", 4, NOW - 500 * DAY);
  pruneStats(stats, NOW);
  assert.deepEqual(Object.keys(stats.days), []);
  assert.equal(summarize(stats, "all", NOW).ads, 4);
});

test("corrupted stats become clean stats", () => {
  const clean = sanitizeStats({ since: "x", days: { bad: { ads: 1 }, [dayKey(NOW)]: { ads: -3, trackers: 2.9, threats: "x" } }, archived: null }, NOW);
  assert.deepEqual(clean.days, { [dayKey(NOW)]: { ads: 0, trackers: 2, threats: 0 } });
  assert.equal(clean.since, NOW);
  assert.deepEqual(sanitizeStats("nonsense", NOW), emptyStats(NOW));
});

test("corrupted layouts become usable layouts", () => {
  assert.deepEqual(sanitizeLayout(null), defaultLayout());
  assert.deepEqual(sanitizeLayout({ widgets: "x" }), defaultLayout());
  assert.deepEqual(sanitizeLayout(null, true), defaultLayout(true));
  assert.deepEqual(defaultLayout(true).widgets.filter((widget) => widget.visible).map((widget) => widget.id), ["bookmarks", "stats"]);
  assert.equal(defaultLayout().widgets.every((widget) => widget.visible), true);
  const partial = sanitizeLayout({ widgets: [{ id: "notes", visible: false, size: "large" }, { id: "nope" }, { id: "notes" }, { id: "weather", size: "large" }] });
  assert.deepEqual(partial.widgets.map((w) => w.id), ["notes", "weather", "search", "bookmarks", "stats"]);
  assert.equal(partial.widgets[0]!.visible, false);
  assert.equal(partial.widgets[1]!.size, "small");
});

test("layouts move and resize widgets within their allowed sizes", () => {
  const layout = moveWidget(defaultLayout(), "notes", 0);
  assert.equal(layout.widgets[0]!.id, "notes");
  assert.equal(moveWidget(layout, "notes", 99).widgets.at(-1)!.id, "notes");
  assert.equal(updateWidget(layout, "weather", { size: "large" }).widgets.find((w) => w.id === "weather")!.size, "small");
  assert.equal(updateWidget(layout, "stats", { size: "large" }).widgets.find((w) => w.id === "stats")!.size, "large");
});

test("notes keep pinned ones first, then the newest edits", () => {
  const a = { ...createNote("a", 1), updated: 5 };
  const b = { ...createNote("b", 1), updated: 9 };
  const c = { ...createNote("c", 1), updated: 1, pinned: true };
  assert.deepEqual(sortNotes([a, b, c]).map((n) => n.id), ["c", "b", "a"]);
});

test("corrupted notes are repaired or dropped", () => {
  const notes = sanitizeNotes([{ id: "x", text: "hi", color: "plaid" }, { id: "x", text: "dup" }, { text: "no id" }, null, { id: "y", text: 3 }], NOW);
  assert.equal(notes.length, 1);
  assert.equal(notes[0]!.color, "ion");
  assert.deepEqual(sanitizeNotes("nope"), []);
});

test("note edits ignore invalid values", () => {
  const [note] = patchNote([createNote("a", 1)], "a", { color: "plaid" as never, text: "new" }, 5);
  assert.equal(note!.color, "ion");
  assert.equal(note!.text, "new");
  assert.equal(note!.updated, 5);
});

test("settings fall back to safe defaults", () => {
  const settings = sanitizeSettings({ background: "neon", statsPeriod: "never", temperatureUnit: "kelvin", bookmarksFolder: 4 });
  assert.equal(settings.background, "gallery");
  assert.equal(settings.galleryChoice, DEFAULT_ITEM.page);
  assert.equal(settings.videoPaused, false);
  assert.equal(settings.showClock, false);
  assert.equal(settings.showDate, false);
  assert.equal(sanitizeSettings({ showClock: true }).showClock, true);
  assert.equal(settings.statsPeriod, "7d");
  assert.equal(settings.temperatureUnit, "celsius");
  assert.equal(settings.bookmarksFolder, null);
  assert.equal(sanitizeSettings({ background: "plain" }).background, "plain");
  assert.equal(sanitizeSettings({ background: "custom", videoPaused: true }).videoPaused, true);
  assert.equal(sanitizeSettings({ videoPaused: "yes", showClock: 0 }).videoPaused, false);
});

test("the old black hole background becomes Orbit Gallery's first video", () => {
  const moved = sanitizeSettings({ background: "default", galleryChoice: "daily", galleryCategory: "nature" });
  assert.equal(moved.background, "gallery");
  assert.equal(moved.galleryChoice, DEFAULT_ITEM.page);
  assert.equal(sanitizeSettings({ background: "gallery", galleryChoice: "daily" }).galleryChoice, "daily");
  assert.equal(engineForKeyword("search.brave.com"), "brave");
  assert.equal(engineForKeyword("example.com"), "default");
});

test("the dashboard follows the browser theme", () => {
  assert.equal(resolveTheme(true), "dark");
  assert.equal(resolveTheme(false), "light");
});

test("only block rules count as blocks", () => {
  assert.equal(categoryOfMatch("ads", 5), "ads");
  assert.equal(categoryOfMatch("trackers", ALLOW_ID_BASE - 1), "trackers");
  assert.equal(categoryOfMatch("ads", ALLOW_ID_BASE), null);
  assert.equal(categoryOfMatch("_dynamic", 1), null);
  assert.equal(categoryOfMatch("_session", 1), null);
});

test("site switches apply to web pages only", () => {
  assert.equal(siteOf("https://Example.COM/a?b=1"), "example.com");
  assert.equal(siteOf("chrome://settings"), null);
  assert.equal(siteOf("chrome-extension://abc/x.html"), null);
  assert.equal(siteOf("not a url"), null);
  assert.equal(siteOf(undefined), null);
});

test("host lists are cleaned before they become rules", () => {
  assert.deepEqual(normalizeHosts(["B.example", "a.example", "a.example", "bad host", 4, ""]), ["a.example", "b.example"]);
  assert.deepEqual(normalizeHosts("x"), []);
  const rule = allowRule(1, ["a.example"]);
  assert.equal(rule.action.type, "allowAllRequests");
  assert.ok(rule.priority! > 3, "must outrank every compiled rule");
});

test("privacy settings fall back to the protective default", () => {
  const settings = sanitizePrivacy({ fingerprinting: "x", webrtc: "y", clearOnStart: ["cookies", "nope", "cookies"], historyDays: 12 });
  assert.equal(settings.fingerprinting, "standard");
  assert.equal(settings.webrtc, "default_public_interface_only");
  assert.deepEqual(settings.clearOnStart, ["cookies"]);
  assert.equal(settings.privateSearch, "default");
  assert.equal(settings.privateAutofill, true);
  assert.equal(sanitizePrivacy({ privateSearch: "duckduckgo" }).privateSearch, "duckduckgo");
  assert.equal(sanitizePrivacy({ privateSearch: "nope" }).privateSearch, "default");
  assert.equal(settings.historyDays, 0);
  assert.equal(sanitizePrivacy({ fingerprinting: "off" }).fingerprinting, "off");
});

test("clearing cookies clears all site storage", () => {
  const options = removalOptions(["cookies", "history"]);
  assert.equal(options.cookies, true);
  assert.equal(options.localStorage, true);
  assert.equal(options.indexedDB, true);
  assert.equal(options.history, true);
  assert.equal(options.cache, undefined);
  assert.deepEqual(removalOptions([]), {});
});

test("history cleanup only runs when chosen", () => {
  assert.equal(historyCutoff(0, NOW), null);
  assert.equal(historyCutoff(30, NOW), NOW - 30 * DAY);
});

test("sites with Shields off keep real values, subdomains included", () => {
  assert.deepEqual(excludeMatches(["a.example"]), ["*://a.example/*", "*://*.a.example/*"]);
});

test("site hiding rules cover subdomains, and never a bare top-level domain", () => {
  assert.deepEqual(hostSuffixes("a.b.example.com"), ["a.b.example.com", "b.example.com", "example.com"]);
  assert.deepEqual(hostSuffixes("localhost"), []);
});

test("the extension and the rule compiler pick the same shard", async () => {
  const compiler = await import(String(new URL("../src/shared/filter-compiler.mjs", import.meta.url)));
  for (const host of ["example.com", "news.example.org", "xn--e1afmkfd.xn--p1ai", "a.b.c.d"]) {
    assert.equal(cosmeticShard(host), compiler.cosmeticShard(host));
  }
});

test("a site's exception beats its hiding rule", () => {
  const css = cosmeticCss([{ hide: [".a", ".b"] }, { show: [".b", ".c"] }]);
  assert.match(css, /^\.a\{display:none!important\}$/m);
  assert.doesNotMatch(css, /\.b\{display:none/);
  assert.match(css, /\.b\{display:revert!important\}/);
  assert.match(css, /\.c\{display:revert!important\}/);
});

test("weather requests round the location", () => {
  assert.equal(roundCoordinate(30.0626), 30.1);
  const url = new URL(forecastUrl({ latitude: 30.0626, longitude: 31.2497 }, "celsius"));
  assert.equal(url.searchParams.get("latitude"), "30.1");
  assert.equal(url.searchParams.get("longitude"), "31.2");
  assert.equal(url.hostname, "api.open-meteo.com");
});

test("weather parsing rejects incomplete answers", () => {
  const good = { current: { temperature_2m: 21.6, weather_code: 3, is_day: 1 }, daily: { temperature_2m_max: [25.2], temperature_2m_min: [14.5] } };
  assert.deepEqual(parseForecast(good, NOW), { temperature: 22, high: 25, low: 15, code: 3, isDay: true, fetchedAt: NOW });
  assert.equal(parseForecast({ current: {} }, NOW), null);
  assert.equal(parseForecast(null, NOW), null);
  assert.deepEqual(parsePlaces({ results: [{ name: "Cairo", latitude: 30, longitude: 31, country: "Egypt" }, { name: "x" }] }), [{ name: "Cairo", detail: "Egypt", latitude: 30, longitude: 31 }]);
  assert.equal(weatherConditionKey(0), "weatherClear");
  assert.equal(weatherConditionKey(1234), "weatherUnknown");
  assert.equal(new URL(geocodeUrl("Cairo", "ar")).searchParams.get("language"), "ar");
  assert.equal(new URL(geocodeUrl("Cairo", "../x")).searchParams.get("language"), "en");
});

test("weather reports expire", () => {
  const report = parseForecast({ current: { temperature_2m: 1, weather_code: 0 }, daily: { temperature_2m_max: [1], temperature_2m_min: [1] } }, NOW)!;
  assert.equal(isFresh(report, NOW + 1000), true);
  assert.equal(isFresh(report, NOW + WEATHER_CACHE_MS + 1), false);
  assert.equal(isFresh(null, NOW), false);
});

test("release check compares versions and accepts only Orbit's release pages", async () => {
  const { compareVersions, isNewer, sanitizeRelease, RELEASES } = await import("../src/shared/updates.ts");
  assert.equal(compareVersions("157.0.8103.38", "157.0.8103.38"), 0);
  assert.equal(compareVersions("158.0.1.2", "157.9.9999.99"), 1);
  assert.equal(compareVersions("157.0.8103", "157.0.8103.1"), -1);
  const release = sanitizeRelease({ tag: "v1.2.0", browserVersion: "158.0.7000.10", url: `${RELEASES}tag/v1.2.0` });
  assert.ok(release);
  assert.equal(isNewer(release, "157.0.8103.38"), true);
  assert.equal(isNewer(release, "158.0.7000.10"), false);
  assert.equal(isNewer(release, "not a version"), false);
  assert.equal(sanitizeRelease({ tag: "v1.2.0", browserVersion: "158.0.7000.10", url: "https://example.com/" }), null);
  assert.equal(sanitizeRelease({ tag: "1.2", browserVersion: "158", url: `${RELEASES}tag/1.2` }), null);
  assert.equal(sanitizeRelease(null), null);
});

test("blocked hosts are counted per host, capped, and listed most blocked first", () => {
  const hosts = emptyBlockedHosts();
  addBlockedHost(hosts, "trackers", "https://b.example/pixel?id=1");
  addBlockedHost(hosts, "trackers", "https://a.example/t.js");
  addBlockedHost(hosts, "trackers", "https://b.example/other", 2);
  addBlockedHost(hosts, "ads", "not a url");
  assert.deepEqual(blockedList(hosts.trackers), [
    { host: "b.example", count: 3 },
    { host: "a.example", count: 1 },
  ]);
  assert.deepEqual(blockedList(hosts.ads), []);
  for (let i = 0; i < MAX_BLOCKED_HOSTS + 10; i++) addBlockedHost(hosts, "ads", `https://h${i}.example/`);
  assert.equal(Object.keys(hosts.ads).length, MAX_BLOCKED_HOSTS);
  addBlockedHost(hosts, "ads", "https://h0.example/");
  assert.equal(hosts.ads["h0.example"], 2);
});

test("notes are titled by their first line, and empty ones are not kept", () => {
  assert.deepEqual(noteSummary("\n  Groceries \nmilk\n\neggs"), { title: "Groceries", body: "milk eggs" });
  assert.deepEqual(noteSummary(""), { title: "", body: "" });
  const first = { ...createNote("a", NOW), text: "first" };
  const empty = createNote("b", NOW);
  assert.deepEqual(upsertNote([], empty), []);
  const one = upsertNote([], first);
  assert.deepEqual(one.map((note) => note.id), ["a"]);
  const second = { ...createNote("c", NOW), text: "second" };
  assert.deepEqual(upsertNote(one, second).map((note) => note.id), ["c", "a"]);
  assert.deepEqual(upsertNote(one, { ...first, text: "  " }), []);
  assert.deepEqual(dropEmptyNotes([first, empty]).map((note) => note.id), ["a"]);
});

test("new tab settings keep valid choices and drop bad ones", () => {
  const good = sanitizeSettings({ background: "color", color: "nebula", clockFormat: "24", showDate: false, searchEngine: "brave", topSitesMode: "frequent", shortcutRows: 2, hiddenSites: ["https://a.example/", "https://a.example/", 5] });
  assert.equal(good.background, "color");
  assert.equal(good.color, "nebula");
  assert.equal(good.clockFormat, "24");
  assert.equal(good.showDate, false);
  assert.equal(good.searchEngine, "brave");
  assert.equal(good.topSitesMode, "frequent");
  assert.equal(good.shortcutRows, 2);
  assert.deepEqual(good.hiddenSites, ["https://a.example/"]);
  const bad = sanitizeSettings({ background: "neon", color: "plaid", clockFormat: 13, searchEngine: "askjeeves", topSitesMode: "random", shortcutRows: 3, hiddenSites: "x" });
  assert.equal(bad.background, "gallery");
  assert.equal(bad.color, "midnight");
  assert.equal(bad.clockFormat, "auto");
  assert.equal(bad.searchEngine, "google");
  assert.equal(bad.topSitesMode, "favorites");
  assert.equal(bad.shortcutRows, 1);
  assert.deepEqual(bad.hiddenSites, []);
});

test("searches go to the chosen engine, or to the browser's own", () => {
  assert.equal(searchUrl("default", "cats"), null);
  assert.equal(searchUrl("google", "cats & dogs"), "https://www.google.com/search?q=cats%20%26%20dogs");
  assert.equal(searchUrl("startpage", "a"), "https://www.startpage.com/do/search?query=a");
});

test("the gallery keeps only Pixabay videos, adds Orbit's space videos, and picks one per day", () => {
  const poster = (id: number) => `https://cdn.pixabay.com/video/2022/11/22/${id}-774507949_small.jpg`;
  const video = (id: number) => `https://cdn.pixabay.com/video/2022/11/22/${id}-774507949_small.mp4`;
  const raw = {
    categories: {
      nature: [
        { page: "https://pixabay.com/videos/id-1/", title: "A", poster: poster(1), video: video(1), author: "X", license: "Pixabay Content License" },
        { page: "https://pixabay.com/videos/id-2/", title: "B", poster: poster(2), author: "Y", license: "Pixabay Content License" },
        { page: "bad", title: "C", poster: "https://elsewhere.example/c.jpg", author: "Z" },
        { page: "bad", title: "D", poster: poster(4), video: "https://elsewhere.example/d.mp4", author: "Z" },
        { page: "bad", title: "E", poster: "https://upload.wikimedia.org/e.jpg", author: "Z" },
      ],
    },
  };
  const gallery = sanitizeGallery(raw);
  assert.equal(gallery.categories.nature?.length, 2);
  assert.deepEqual(gallery.categories.space?.slice(0, 2), [DEFAULT_ITEM, NASA_BLACK_HOLE]);
  const day = new Date(2026, 10, 15, 9).getTime();
  const later = new Date(2026, 10, 15, 22).getTime();
  assert.equal(currentItem(gallery, "nature", "daily", day), currentItem(gallery, "nature", "daily", later));
  assert.equal(currentItem(gallery, "nature", "https://pixabay.com/videos/id-2/", day)?.title, "B");
  assert.equal(currentItem(gallery, "christmas", "daily", day), null);
  const first = gallery.categories.nature![0]!;
  assert.equal(thumbnailOf(first), poster(1).replace("_small.jpg", "_tiny.jpg"));
  assert.equal(thumbnailOf(DEFAULT_ITEM), "media/space.jpg");
  assert.equal(playsVideo(first, "video"), true);
  assert.equal(playsVideo(first, "video", false), false);
  assert.equal(playsVideo(DEFAULT_ITEM, "video", false), true);
  assert.equal(playsVideo(first, "still"), false);
  assert.equal(playsVideo(gallery.categories.nature![1]!, "video"), false);
  assert.equal(itemsIn(gallery, "all").length, 4);
  assert.equal(mediaTypeOf(video(1)), "video/mp4");
  assert.equal(mediaTypeOf(poster(1)), "image/jpeg");
});

test("gallery videos keep a valid play range and drop a bad one", () => {
  const poster = "https://cdn.pixabay.com/video/2022/11/22/1-774507949_small.jpg";
  const video = "https://cdn.pixabay.com/video/2022/11/22/1-774507949_small.mp4";
  const item = (start: unknown, end: unknown) => ({ page: "https://pixabay.com/videos/id-1/", title: "A", poster, video, author: "X", license: "Pixabay Content License", start, end });
  const kept = sanitizeGallery({ categories: { nature: [item(7, 60)] } }).categories.nature![0]!;
  assert.equal(kept.start, 7);
  assert.equal(kept.end, 60);
  for (const [start, end] of [[60, 7], [-1, 10], ["7", 60], [0, 1]]) {
    const dropped = sanitizeGallery({ categories: { nature: [item(start, end)] } }).categories.nature![0]!;
    assert.equal(dropped.start, undefined);
  }
  assert.equal(thumbnailOf(kept), "https://cdn.pixabay.com/video/2022/11/22/1-774507949_tiny.jpg");
});

test("an AMP copy leads to the page its publisher names", () => {
  assert.equal(publisherPage("https://amp.site.test/a#x", "https://www.site.test/a#top"), "https://www.site.test/a");
  assert.equal(publisherPage("https://www.site.test/a/amp", "/a"), "https://www.site.test/a");
  assert.equal(publisherPage("https://www.site.test/a?amp=1", "https://www.site.test/a"), "https://www.site.test/a");
  assert.equal(publisherPage("https://www.site.test/a#x", "https://www.site.test/a"), null);
  assert.equal(publisherPage("https://www.site.test/a", "https://www.site.test/a"), null);
  for (const bad of [null, "", "javascript:alert(1)", "data:text/html,x", "https://user:pass@site.test/", "https://"]) assert.equal(publisherPage("https://amp.site.test/", bad), null);
});

test("a tab sent straight back to the AMP copy stays there", () => {
  const exits = new AmpExits();
  assert.equal(exits.allow(1, "https://site.test/a", NOW), true);
  assert.equal(exits.allow(2, "https://site.test/a", NOW), true);
  assert.equal(exits.allow(1, "https://site.test/a", NOW + 1000), false);
  assert.equal(exits.allow(1, "https://site.test/b", NOW + 2000), true);
  assert.equal(exits.allow(1, "https://site.test/b", NOW + 2000 + AMP_RETURN_MS + 1), true);
});

test("a site to forget covers its subdomains and nothing else", () => {
  assert.equal(forgetName("www.shop.test"), "shop.test");
  assert.equal(forgetName("www.test"), "www.test");
  assert.equal(forgottenSite("a.b.shop.test", ["shop.test"]), "shop.test");
  assert.equal(forgottenSite("myshop.test", ["shop.test"]), null);
  assert.equal(forgottenSite("localhost", ["localhost"]), "localhost");
  assert.equal(forgottenSite("", ["shop.test"]), null);
});

test("a site is forgotten only when no other tab has it", () => {
  assert.deepEqual(closedSites(["a.test", "b.test"], [["b.test"], []]), ["a.test"]);
  assert.deepEqual(closedSites([], [["b.test"]]), []);
});

test("the addresses to clear include the ones seen", () => {
  assert.deepEqual(originsOf("a.test", ["https://m.a.test:8443", "https://a.test"]), ["https://m.a.test:8443", "https://a.test", "http://a.test", "https://www.a.test", "http://www.a.test"]);
  assert.deepEqual(sanitizeOrigins({ "a.test": ["https://a.test", "javascript:x", 5], "bad/": ["https://b.test"], "c.test": "x" }), { "a.test": ["https://a.test"] });
  assert.deepEqual(sanitizeOrigins(null), {});
});

test("options of one site cover its subdomains and end with Shields", () => {
  const map = sanitizeSiteOptions({ "a.example": { blockScripts: true, cookies: "nope" }, "bad host": { blockScripts: true } });
  assert.deepEqual(map, { "a.example": { ...NO_OPTIONS, blockScripts: true } });
  assert.equal(optionsFor("www.a.example", map).blockScripts, true);
  assert.equal(optionsFor("b.example", map).blockScripts, false);
  assert.deepEqual(withOptions(map, "www.a.example", NO_OPTIONS), {});
  assert.deepEqual(Object.keys(withOptions({}, "c.example", { ...NO_OPTIONS, cookies: "allow" })), ["c.example"]);
  assert.deepEqual(regularRules(map, []), [{ type: "javascript", primaryPattern: "*://*.a.example/*", setting: "block" }]);
  assert.deepEqual(regularRules(map, ["a.example"]), []);
  assert.deepEqual(sitesByLevel({ "a.example": { ...NO_OPTIONS, fingerprinting: "strict" } }), { off: [], standard: [], strict: ["a.example"] });
});

test("private windows start from the site options of normal windows", () => {
  const blocked = { "a.example": { ...NO_OPTIONS, blockScripts: true, cookies: "block" as const } };
  assert.deepEqual(privateRules(blocked, [], {}, []), []);
  assert.deepEqual(privateRules(blocked, [], { "a.example": NO_OPTIONS }, []).map((r) => [r.type, r.setting]), [["javascript", "allow"], ["cookies", "allow"]]);
  assert.deepEqual(privateRules(blocked, [], {}, ["a.example"]).map((r) => r.setting), ["allow", "allow"]);
  const open = { "a.example": { ...NO_OPTIONS, cookies: "allow" as const } };
  assert.deepEqual(regularRules(open, []), [{ type: "cookies", primaryPattern: "<all_urls>", secondaryPattern: "*://*.a.example/*", setting: "allow" }]);
  assert.deepEqual(privateRules(open, [], { "a.example": NO_OPTIONS }, []), [{ type: "cookies", primaryPattern: "<all_urls>", secondaryPattern: "*://*.a.example/*", setting: "block" }]);
});

test("a site report names the site and never the page", () => {
  const url = new URL(reportUrl({ host: "a.example", version: "1.0.11", os: "win", shieldsOn: true, options: NO_OPTIONS, extras: ["cookies"] }));
  assert.equal(url.origin + url.pathname, "https://github.com/MohamedHussein811/orbit/issues/new");
  assert.equal(url.searchParams.get("title"), "Broken site: a.example");
  assert.match(url.searchParams.get("body")!, /Orbit: 1\.0\.11 \(win\)\nShields: on\nScripts: allowed/);
});

test("picked elements belong to a site and its subdomains", () => {
  const map = withHide(withHide({}, "www.a.example", "#ad"), "m.a.example", ".box > p");
  assert.deepEqual(map, { "a.example": ["#ad"], "m.a.example": [".box > p"] });
  assert.deepEqual(hidesFor("m.a.example", map), [".box > p", "#ad"]);
  assert.deepEqual(withHide(map, "a.example", "#ad"), map);
  assert.deepEqual(withoutHides(map, "a.example", "#ad"), { "m.a.example": [".box > p"] });
  assert.deepEqual(withoutHides(map, "m.a.example"), {});
  assert.deepEqual([isSelector("a{}"), isSelector("x /* y"), isSelector(""), isSelector('[title="a"]')], [false, false, false, true]);
  assert.deepEqual(sanitizeHides({ "a.example": ["p", 3, "p", "}"], "b c": ["p"], "c.example": "p" }), { "a.example": ["p"] });
});

test("the recap adds up everything since counting began", () => {
  const now = new Date(2026, 11, 22, 12).getTime();
  const stats = sanitizeStats({ since: now - 10 * 86_400_000, days: { "2026-12-20": { ads: 30, trackers: 10 }, "2026-12-22": { ads: 5 }, "2026-11-30": { threats: 5 } }, archived: { ads: 50 } });
  const { total, counts, perDay, busiest, months } = recap(stats, now);
  assert.deepEqual([total, counts, perDay], [100, { ads: 85, trackers: 10, threats: 5 }, 10]);
  assert.deepEqual(busiest, { day: "2026-12-20", total: 40 });
  assert.deepEqual(months, [{ month: "2026-12", total: 45 }, { month: "2026-11", total: 5 }]);
  assert.deepEqual([recap(emptyStats(now), now).busiest, recap(emptyStats(now), now).perDay], [null, 0]);
});

test("custom filters: hosts files and bare names block hosts, comments and local names go", () => {
  assert.equal(normalizeList("# hosts\n0.0.0.0 ads.example # x\n127.0.0.1 localhost\nTrack.Example\n##.ad\n||a.example^\n!#if env_firefox\nno\n!#endif"), "||ads.example^\n||track.example^\n##.ad\n||a.example^");
  assert.deepEqual(listHeader("[Adblock Plus 2.0]\n! Title: My list\n! Expires: 12 hours\n||x.example^"), { title: "My list", expires: 1 });
  assert.deepEqual(listHeader("# Title: Hosts\n0.0.0.0 x.example"), { title: "Hosts", expires: 4 });
});

test("custom filters: only secure addresses, and unusable filters are named", () => {
  assert.equal(listAddress(" https://lists.example/a.txt#top "), "https://lists.example/a.txt");
  for (const bad of ["http://lists.example/a.txt", "file:///c:/a.txt", "https://me:pw@lists.example/", "nonsense", 5]) assert.equal(listAddress(bad), null);
  assert.deepEqual(unsupportedFilters("! note\n||a.example^\nb.example##.ad\nb.example##+js(x)\n||c.example^$popup\n@@||d.example^$ghide\n$removeparam=ref\n||e.example^$csp=x\nb.example##p:has-text(ad)"), ["b.example##+js(x)", "||e.example^$csp=x", "b.example##p:has-text(ad)"]);
  const { lists, text } = sanitizeCustom({ text: 4, lists: [{ url: "https://a.example/l.txt", updated: 1000, expires: 90 }, { url: "https://a.example/l.txt" }, { url: "http://b.example/" }, null] });
  assert.deepEqual([text, lists.length, lists[0]!.title, lists[0]!.expires], ["", 1, "a.example", 4]);
  assert.deepEqual([isDue(lists[0]!, 1000 + 3 * 86_400_000), isDue(lists[0]!, 1000 + 4 * 86_400_000)], [false, true]);
});

test("custom filters: own filters come first, switch off list filters, and hiding is safe", () => {
  const { rules, over, generic, sites, exceptions } = compileCustom("||own.example^\n||list.example^$badfilter\n##.mine > b\n##.known\n##a/*\n@@||s.example^$ehide", ["||list.example^\n||other.example^\n$removeparam=ref\n@@||fine.example^\ns.example##.ad"], new Set([".known"]));
  assert.equal(over, 0);
  assert.deepEqual(rules[0]!.condition.requestDomains, ["own.example"]);
  assert.ok(!JSON.stringify(rules).includes("list.example"));
  assert.deepEqual(rules.map(({ id }) => id).sort((a, b) => a - b), [10, 11, 12, 500_000, 1_000_000]);
  assert.deepEqual(generic, [".mine > b"]);
  assert.deepEqual(sites["s.example"]!.hide, [".ad"]);
  assert.deepEqual(exceptions, { generic: ["s.example"], specific: ["s.example"] });
});

test("custom filters: rules beyond the browser's limits are left out and counted", () => {
  const rules = compileCustom("/a[0-9]+b/\n/c[0-9]+d/\n/path/x.\n/path/y.\n$removeparam=q\n$removeparam=r", []).rules;
  const fit = fitRules(rules, { all: 4, unsafe: 1, regex: 1 });
  assert.deepEqual([fit.rules.length, fit.over], [4, 2]);
  assert.equal(fit.rules.filter((rule) => rule.condition.regexFilter).length, 1);
});

test("a match in the custom rules counts, Orbit's own switches do not", () => {
  assert.deepEqual([categoryOfMatch("_dynamic", 1), categoryOfMatch("_dynamic", 10), categoryOfMatch("_dynamic", 500_000), categoryOfMatch("_dynamic", 1_000_000)], [null, "ads", null, null]);
});
