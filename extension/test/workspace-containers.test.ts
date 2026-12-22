import assert from "node:assert/strict";
import { test } from "node:test";
import { captureWindows, sanitizeWorkspaces } from "../src/shared/workspaces.ts";

type FakeTab = { id: number; url: string; pinned: boolean; active: boolean; orbitContainer?: string };
type Create = { windowId: number; url: string; index: number; active: boolean; pinned: boolean; orbitContainer?: string };

const windows: Array<{ id: number; tabs: FakeTab[] }> = [];
const stored: { workspaces?: unknown } = {};
let ids = 0;
const event = { addListener: () => undefined };
Object.assign(globalThis, {
  chrome: {
    storage: { local: { get: async () => stored } },
    windows: {
      getAll: async () => [],
      create: async ({ url }: { url?: string }) => {
        const window = { id: ++ids, tabs: [{ id: ++ids, url: url ?? "chrome://newtab/", pinned: false, active: true }] };
        windows.push(window);
        return structuredClone(window);
      },
    },
    tabs: {
      onUpdated: event,
      onActivated: event,
      onRemoved: event,
      create: async ({ windowId, index, ...tab }: Create) => {
        if (tab.url.includes("refused")) throw new Error("refused");
        const { tabs } = windows.find(({ id }) => id === windowId)!;
        if (tab.active) for (const other of tabs) other.active = false;
        const created = { id: ++ids, ...tab };
        tabs.splice(index, 0, created);
        return created;
      },
      update: async (id: number, change: object) => Object.assign(windows.flatMap(({ tabs }) => tabs).find((tab) => tab.id === id)!, change),
      remove: async (id: number) => windows.forEach((window) => (window.tabs = window.tabs.filter((tab) => tab.id !== id))),
    },
  },
});
const { openWorkspace } = await import("../src/background/workspaces.ts");

const saved = (tabs: object[], active: number) => ({ id: "w", name: "W", saved: 1, windows: [{ tabs, groups: [], active }] });
const shape = () => windows.at(-1)!.tabs.map(({ url, active, pinned, orbitContainer }) => [url, active, pinned, orbitContainer ?? null]);

test("a tab's container is saved, and only an id is kept", () => {
  const tab = { url: "https://a.test/", title: "A", pinned: false, active: true };
  const [window] = captureWindows([{ incognito: false, tabs: [{ ...tab, orbitContainer: "0a1b" }, tab] }], []);
  assert.deepEqual(window!.tabs, [{ url: "https://a.test/", title: "A", container: "0a1b" }, { url: "https://a.test/", title: "A" }]);
  const read = sanitizeWorkspaces([saved([{ ...tab, container: "0a1b" }, { ...tab, container: "../x" }, { ...tab, container: 5 }], 0)]);
  assert.deepEqual(read[0]!.windows[0]!.tabs.map(({ container }) => container), ["0a1b", undefined, undefined]);
});

test("tabs open in their containers, also the one the window shows", async () => {
  stored.workspaces = [saved([{ url: "https://pin.test/", pinned: true, container: "aa" }, { url: "https://a.test/" }, { url: "https://b.test/", container: "bb" }, { url: "https://c.test/" }], 2)];
  assert.deepEqual(await openWorkspace("w", false), { refused: 0 });
  assert.deepEqual(shape(), [["https://pin.test/", false, true, "aa"], ["https://a.test/", false, false, null], ["https://b.test/", true, false, "bb"], ["https://c.test/", false, false, null]]);
});

test("a pinned tab in a container can be the shown one", async () => {
  stored.workspaces = [saved([{ url: "https://pin.test/", pinned: true, container: "aa" }, { url: "https://a.test/" }], 0)];
  await openWorkspace("w", false);
  assert.deepEqual(shape(), [["https://pin.test/", true, true, "aa"], ["https://a.test/", false, false, null]]);
});

test("the window stays when the browser refuses the shown page", async () => {
  stored.workspaces = [saved([{ url: "https://refused.test/", container: "aa" }, { url: "https://a.test/" }], 0)];
  assert.deepEqual(await openWorkspace("w", false), { refused: 1 });
  assert.deepEqual(shape(), [["chrome://newtab/", true, false, null], ["https://a.test/", false, false, null]]);
});
