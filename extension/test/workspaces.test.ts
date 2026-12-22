import assert from "node:assert/strict";
import { test } from "node:test";
import { canReopen, captureWindows, countTabs, sanitizeWorkspaces, type OpenWindow } from "../src/shared/workspaces.ts";

const tab = (url: string, extra: object = {}) => ({ url, title: url, pinned: false, active: false, groupId: -1, ...extra });
const open = (extra: Partial<OpenWindow>): OpenWindow => ({ incognito: false, type: "normal", state: "normal", left: 10, top: 20, width: 900, height: 700, ...extra });

test("pages that hold nothing or cannot be opened again are left out", () => {
  assert.equal(canReopen("https://example.com/"), true);
  assert.equal(canReopen("chrome://settings/"), true);
  for (const url of ["chrome://newtab/", "chrome://new-tab-page/", "about:blank", "javascript:alert(1)", "data:text/html,x", "blob:https://example.com/1", ""]) assert.equal(canReopen(url), false, url);
});

test("a window keeps its pins, groups, place and shown tab", () => {
  const [window] = captureWindows(
    [open({ tabs: [tab("https://pin.test/", { pinned: true }), tab("https://a.test/", { groupId: 7 }), tab("https://b.test/", { groupId: 7, active: true }), tab("https://c.test/")] })],
    [{ id: 3, title: "Other", color: "red", collapsed: false }, { id: 7, title: "Trip", color: "blue", collapsed: true }],
  );
  assert.deepEqual(window, {
    tabs: [
      { url: "https://pin.test/", title: "https://pin.test/", pinned: true },
      { url: "https://a.test/", title: "https://a.test/", group: 0 },
      { url: "https://b.test/", title: "https://b.test/", group: 0 },
      { url: "https://c.test/", title: "https://c.test/" },
    ],
    groups: [{ title: "Trip", color: "blue", collapsed: true }],
    active: 2,
    bounds: { left: 10, top: 20, width: 900, height: 700 },
  });
});

test("private windows, popups and windows with nothing to keep are left out", () => {
  const tabs = [tab("https://a.test/", { active: true })];
  assert.deepEqual(captureWindows([open({ incognito: true, tabs }), open({ type: "popup", tabs }), open({ tabs: [tab("chrome://newtab/")] })], []), []);
});

test("the next kept tab is shown when the shown one is not kept", () => {
  const shown = (tabs: OpenWindow["tabs"]) => captureWindows([open({ tabs })], [], (url) => url === "https://skip.test/")[0]!.active;
  assert.equal(shown([tab("https://a.test/"), tab("https://skip.test/", { active: true }), tab("https://b.test/")]), 1);
  assert.equal(shown([tab("https://a.test/"), tab("https://skip.test/", { active: true })]), 0);
});

test("a maximized window keeps no size", () => {
  const [window] = captureWindows([open({ state: "maximized", tabs: [tab("https://a.test/")] })], []);
  assert.equal(window!.maximized, true);
  assert.equal("bounds" in window!, false);
});

test("stored workspaces are checked before use, newest first", () => {
  const windows = [{ tabs: [{ url: "https://a.test/", title: "A", group: 4 }, { url: "javascript:1", title: "x" }], groups: [{ title: "G", color: "nope" }], active: 9 }];
  const kept = sanitizeWorkspaces([
    { id: "old", name: " Old ", saved: 1, windows },
    { id: "new", name: "New", saved: 2, windows },
    { id: "new", name: "Twice", saved: 3, windows },
    { id: "empty", name: "Empty", saved: 4, windows: [{ tabs: [] }] },
    null,
    "text",
  ]);
  assert.deepEqual(kept.map(({ id, name }) => [id, name]), [["new", "New"], ["old", "Old"]]);
  assert.deepEqual(kept[0]!.windows, [{ tabs: [{ url: "https://a.test/", title: "A" }], groups: [{ title: "G", color: "grey" }], active: 0 }]);
  assert.equal(countTabs(kept[0]!.windows), 1);
  assert.deepEqual(sanitizeWorkspaces({}), []);
});
