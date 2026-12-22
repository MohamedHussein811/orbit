// Opens a saved workspace: its windows, with their tabs, pins and tab groups. Only the page each
// window shows stays loaded. The others are put to sleep once they have a title, and load when
// they are opened.

import { sanitizeWorkspaces, type WorkspaceWindow } from "../shared/workspaces.ts";

const asleepSoon = new Set<number>();

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (!asleepSoon.has(tabId) || (!change.title && change.status !== "complete")) return;
  asleepSoon.delete(tabId);
  if (!tab.active) void chrome.tabs.discard(tabId).catch(() => undefined);
});
chrome.tabs.onActivated.addListener(({ tabId }) => asleepSoon.delete(tabId));
chrome.tabs.onRemoved.addListener((tabId) => asleepSoon.delete(tabId));

async function createWindow(saved: WorkspaceWindow, url: string): Promise<chrome.windows.Window | undefined> {
  const place = saved.maximized ? { state: "maximized" as const } : (saved.bounds ?? {});
  // A saved place can be on a screen that is no longer connected.
  return chrome.windows.create({ url, ...place }).catch(() => chrome.windows.create({ url }));
}

/** Opens one window. Returns how many of its pages the browser refused to open. */
async function openWindow(saved: WorkspaceWindow): Promise<number> {
  const shown = saved.tabs[saved.active]!;
  let refused = 0;
  const window = await createWindow(saved, shown.url).catch(() => {
    refused++;
    return chrome.windows.create({});
  });
  const windowId = window?.id;
  const first = window?.tabs?.[0]?.id;
  if (windowId === undefined || first === undefined) throw new Error("no window");
  if (shown.pinned) await chrome.tabs.update(first, { pinned: true });

  const ids: Array<number | undefined> = [];
  for (const [index, tab] of saved.tabs.entries()) {
    if (index === saved.active) {
      ids.push(first);
      continue;
    }
    const created = await chrome.tabs.create({ windowId, url: tab.url, index: ids.filter((id) => id !== undefined).length, active: false, pinned: Boolean(tab.pinned) }).catch(() => undefined);
    if (created?.id === undefined) refused++;
    else asleepSoon.add(created.id);
    ids.push(created?.id);
  }

  for (const [index, { title, color, collapsed }] of saved.groups.entries()) {
    const tabIds = ids.filter((id, tab): id is number => id !== undefined && saved.tabs[tab]!.group === index);
    if (!tabIds.length) continue;
    const groupId = await chrome.tabs.group({ tabIds: tabIds as [number, ...number[]], createProperties: { windowId } });
    await chrome.tabGroups?.update(groupId, { title, color, collapsed: Boolean(collapsed) });
  }
  return refused;
}

export async function openWorkspace(id: string, closeOthers: boolean): Promise<{ refused: number }> {
  const { workspaces } = await chrome.storage.local.get("workspaces");
  const workspace = sanitizeWorkspaces(workspaces).find((entry) => entry.id === id);
  if (!workspace) throw new Error("no workspace");
  const before = (await chrome.windows.getAll({ windowTypes: ["normal"] })).filter((window) => !window.incognito);
  let refused = 0;
  for (const window of workspace.windows) refused += await openWindow(window);
  if (closeOthers) await Promise.all(before.map((window) => chrome.windows.remove(window.id!).catch(() => undefined)));
  return { refused };
}
