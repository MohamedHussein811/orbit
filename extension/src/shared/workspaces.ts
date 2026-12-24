// Workspaces: a named set of windows and their tabs, saved on this device and opened again later.

export const GROUP_COLORS = ["grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange"] as const;
export type GroupColor = (typeof GROUP_COLORS)[number];

export interface WorkspaceTab {
  url: string;
  title: string;
  pinned?: true;
  /** Place of the tab's group in the window's |groups|. */
  group?: number;
  /** The tab's container in Settings, if any. */
  container?: string;
}

export interface WorkspaceGroup {
  title: string;
  color: GroupColor;
  collapsed?: true;
}

export interface WorkspaceWindow {
  tabs: WorkspaceTab[];
  groups: WorkspaceGroup[];
  active: number;
  maximized?: true;
  bounds?: { left: number; top: number; width: number; height: number };
}

export interface Workspace {
  id: string;
  name: string;
  saved: number;
  windows: WorkspaceWindow[];
}

/** What is read from an open window. chrome.windows.Window fits it. */
export interface OpenWindow {
  incognito: boolean;
  type?: string;
  state?: string;
  left?: number;
  top?: number;
  width?: number;
  height?: number;
  tabs?: ReadonlyArray<{ url?: string; pendingUrl?: string; title?: string; pinned: boolean; active: boolean; groupId?: number; orbitContainer?: string }>;
}

export interface OpenGroup {
  id: number;
  title?: string;
  color: string;
  collapsed: boolean;
}

export const MAX_NAME = 80;
const MAX_WORKSPACES = 100;
const MAX_WINDOWS = 50;
const MAX_TABS = 500;
const MAX_TITLE = 300;
const MAX_URL = 8192;

/** Pages that can be opened again from their address. A new tab page holds nothing to keep. */
export function canReopen(url: string): boolean {
  return url.length <= MAX_URL && /^(https?|file|ftp|chrome|chrome-extension):/i.test(url) && !/^chrome:\/\/(newtab|new-tab-page)(\/|$)/i.test(url);
}

const isContainer = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9]{1,32}$/.test(id);

const asColor = (color: unknown): GroupColor => (GROUP_COLORS as readonly unknown[]).includes(color) ? (color as GroupColor) : "grey";

/** The regular windows as a workspace keeps them, without the pages |skip| names. */
export function captureWindows(windows: readonly OpenWindow[], groups: readonly OpenGroup[], skip: (url: string) => boolean = () => false): WorkspaceWindow[] {
  return windows.flatMap((window) => {
    if (window.incognito || (window.type && window.type !== "normal")) return [];
    const tabs: WorkspaceTab[] = [];
    const used: OpenGroup[] = [];
    let active = 0;
    for (const tab of window.tabs ?? []) {
      const url = tab.url || tab.pendingUrl || "";
      // The next kept tab stands in when the shown one is not kept.
      if (tab.active) active = tabs.length;
      if (!canReopen(url) || skip(url)) continue;
      const kept: WorkspaceTab = { url, title: (tab.title ?? "").slice(0, MAX_TITLE) };
      if (tab.pinned) kept.pinned = true;
      if (isContainer(tab.orbitContainer)) kept.container = tab.orbitContainer;
      const group = groups.find(({ id }) => id === tab.groupId);
      if (group) {
        if (!used.includes(group)) used.push(group);
        kept.group = used.indexOf(group);
      }
      tabs.push(kept);
    }
    if (!tabs.length) return [];
    const { left, top, width, height } = window;
    const kept: WorkspaceWindow = {
      tabs,
      groups: used.map(({ title, color, collapsed }) => ({ title: title ?? "", color: asColor(color), ...(collapsed ? { collapsed: true as const } : {}) })),
      active: Math.min(active, tabs.length - 1),
    };
    if (window.state === "maximized") kept.maximized = true;
    else if (window.state === "normal" && left !== undefined && top !== undefined && width && height) kept.bounds = { left, top, width, height };
    return [kept];
  });
}

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

function sanitizeWindow(raw: unknown): WorkspaceWindow | null {
  const { tabs, groups, active, maximized, bounds } = (raw ?? {}) as Partial<WorkspaceWindow>;
  if (!Array.isArray(tabs)) return null;
  const keptGroups = (Array.isArray(groups) ? groups : []).map((group) => ({
    title: String(group?.title ?? "").slice(0, MAX_TITLE),
    color: asColor(group?.color),
    ...(group?.collapsed ? { collapsed: true as const } : {}),
  }));
  const keptTabs = tabs
    .filter((tab) => typeof tab?.url === "string" && canReopen(tab.url))
    .slice(0, MAX_TABS)
    .map((tab) => ({
      url: tab.url,
      title: String(tab.title ?? "").slice(0, MAX_TITLE),
      ...(tab.pinned ? { pinned: true as const } : {}),
      ...(isNumber(tab.group) && keptGroups[tab.group] ? { group: tab.group } : {}),
      ...(isContainer(tab.container) ? { container: tab.container } : {}),
    }));
  if (!keptTabs.length) return null;
  const place = bounds && [bounds.left, bounds.top, bounds.width, bounds.height].every(isNumber) ? { left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height } : null;
  return {
    tabs: keptTabs,
    groups: keptGroups,
    active: isNumber(active) ? Math.min(Math.max(0, Math.trunc(active)), keptTabs.length - 1) : 0,
    ...(maximized ? { maximized: true as const } : place ? { bounds: place } : {}),
  };
}

/** Saved workspaces, the newest first. */
export function sanitizeWorkspaces(raw: unknown): Workspace[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw
    .flatMap((entry): Workspace[] => {
      const { id, name, saved, windows } = (entry ?? {}) as Partial<Workspace>;
      if (typeof id !== "string" || !id || seen.has(id) || !Array.isArray(windows)) return [];
      const kept = windows.slice(0, MAX_WINDOWS).flatMap((window) => sanitizeWindow(window) ?? []);
      if (!kept.length) return [];
      seen.add(id);
      return [{ id, name: String(name ?? "").trim().slice(0, MAX_NAME), saved: isNumber(saved) ? saved : 0, windows: kept }];
    })
    .sort((a, b) => b.saved - a.saved)
    .slice(0, MAX_WORKSPACES);
}

export function countTabs(windows: readonly WorkspaceWindow[]): number {
  return windows.reduce((sum, window) => sum + window.tabs.length, 0);
}
