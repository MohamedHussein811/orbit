// orbit://workspaces: saves the open windows under a name, and opens saved ones again.

import { debounce, h, iconButton } from "../newtab/dom.ts";
import { localizePage, t } from "../shared/i18n.ts";
import type { Message } from "../shared/shields.ts";
import { captureWindows, countTabs, sanitizeWorkspaces, type Workspace, type WorkspaceWindow } from "../shared/workspaces.ts";

const FAVICON = 16;

const locale = chrome.i18n.getUILanguage();
const number = (value: number) => value.toLocaleString(locale);
const list = document.getElementById("list")!;
const status = document.getElementById("status")!;
const nameField = document.getElementById("name") as HTMLInputElement;

let workspaces: Workspace[] = [];

const sizeOf = (windows: readonly WorkspaceWindow[]) => t("workspaceSize", number(windows.length), number(countTabs(windows)));

async function openNow(): Promise<WorkspaceWindow[]> {
  const [windows, groups] = await Promise.all([chrome.windows.getAll({ populate: true, windowTypes: ["normal"] }), chrome.tabGroups?.query({}) ?? []]);
  return captureWindows(windows, groups, (url) => url.startsWith(location.origin + location.pathname));
}

async function store(next: readonly Workspace[]): Promise<void> {
  workspaces = sanitizeWorkspaces(next);
  await chrome.storage.local.set({ workspaces });
  draw();
}

function say(...content: Array<Node | string>): void {
  status.replaceChildren(...content);
}

async function open(workspace: Workspace, closeOthers: boolean): Promise<void> {
  say(t("workspaceOpening"));
  const message: Message = { type: "open-workspace", id: workspace.id, closeOthers };
  const reply = (await chrome.runtime.sendMessage(message).catch((error: Error) => ({ error: error.message }))) as { refused?: number; error?: string };
  if (reply.error) say(t("workspaceFailed"));
  else if (reply.refused) say(t("workspaceRefused", number(reply.refused)));
  else say(t("workspaceOpened", workspace.name));
}

async function saveAgain(workspace: Workspace): Promise<void> {
  const windows = await openNow();
  if (!windows.length) return say(t("workspaceNothing"));
  const before = workspaces;
  await store(workspaces.map((entry) => (entry.id === workspace.id ? { ...entry, windows, saved: Date.now() } : entry)));
  sayWithUndo(t("workspaceReplaced", workspace.name), before);
}

async function remove(workspace: Workspace): Promise<void> {
  const before = workspaces;
  await store(workspaces.filter((entry) => entry.id !== workspace.id));
  sayWithUndo(t("workspaceDeleted", workspace.name), before);
}

function sayWithUndo(text: string, before: readonly Workspace[]): void {
  say(text, " ", h("button", { type: "button", class: "link", onclick: () => void store(before).then(() => say()) }, t("undo")));
}

function rename(workspace: Workspace, heading: HTMLElement): void {
  const field = h("input", { type: "text", maxlength: 80, value: workspace.name, "aria-label": t("workspaceName") });
  let done = false;
  const finish = (keep: boolean) => {
    if (done) return;
    done = true;
    const name = field.value.trim();
    if (keep && name && name !== workspace.name) void store(workspaces.map((entry) => (entry.id === workspace.id ? { ...entry, name } : entry)));
    else field.replaceWith(heading);
  };
  field.addEventListener("blur", () => finish(true));
  field.addEventListener("keydown", (event) => {
    if (event.key === "Enter") finish(true);
    if (event.key === "Escape") finish(false);
  });
  heading.replaceWith(field);
  field.focus();
  field.select();
}

function tabList({ tabs }: WorkspaceWindow): HTMLElement {
  return h(
    "ol",
    { class: "window-tabs" },
    ...tabs.map(({ url, title }) => {
      const source = new URL(chrome.runtime.getURL("/_favicon/"));
      source.searchParams.set("pageUrl", url);
      source.searchParams.set("size", String(FAVICON * 2));
      return h("li", { title: url }, h("img", { src: source.href, alt: "", width: FAVICON, height: FAVICON, loading: "lazy" }), h("span", { dir: "auto" }, title || url));
    }),
  );
}

function card(workspace: Workspace): HTMLElement {
  const button = (label: string, run: () => void, kind = "quiet") => h("button", { type: "button", class: `button ${kind}`, onclick: run }, label);
  const heading = h("h2", {}, h("bdi", {}, workspace.name));
  const saved = new Date(workspace.saved).toLocaleDateString(locale, { year: "numeric", month: "long", day: "numeric" });
  return h(
    "li",
    { class: "pane workspace" },
    h("div", { class: "workspace-head" }, heading, iconButton("edit", t("workspaceRename"), () => rename(workspace, heading)), iconButton("trash", t("workspaceDelete"), () => void remove(workspace))),
    h("p", { class: "notice" }, `${sizeOf(workspace.windows)} ${t("workspaceSaved", saved)}`),
    h(
      "div",
      { class: "workspace-actions" },
      button(t("workspaceOpen"), () => void open(workspace, false), "primary"),
      button(t("workspaceSwitch"), () => void open(workspace, true)),
      button(t("workspaceReplace"), () => void saveAgain(workspace)),
    ),
    h("details", {}, h("summary", {}, t("workspaceTabs")), ...workspace.windows.map(tabList)),
  );
}

function draw(): void {
  list.replaceChildren(...(workspaces.length ? workspaces.map(card) : [h("li", { class: "empty" }, t("workspacesEmpty"))]));
}

async function drawOpenNow(): Promise<void> {
  const windows = await openNow();
  document.getElementById("open-now")!.textContent = windows.length ? t("workspaceOpenNow", sizeOf(windows)) : t("workspaceNothing");
}

document.getElementById("save")!.addEventListener("submit", (event) => {
  event.preventDefault();
  void (async () => {
    const windows = await openNow();
    if (!windows.length) return say(t("workspaceNothing"));
    const name = nameField.value.trim() || new Date().toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
    await store([{ id: crypto.randomUUID(), name, saved: Date.now(), windows }, ...workspaces]);
    nameField.value = "";
    say(t("workspaceSavedNow", name));
  })();
});

const refreshOpenNow = debounce(() => void drawOpenNow(), 300);
for (const event of [chrome.tabs.onCreated, chrome.tabs.onUpdated, chrome.tabs.onRemoved, chrome.windows.onRemoved]) {
  (event as chrome.events.Event<() => void>).addListener(refreshOpenNow);
}
chrome.storage.local.onChanged.addListener((changes) => {
  if (!changes.workspaces) return;
  const next = sanitizeWorkspaces(changes.workspaces.newValue);
  if (JSON.stringify(next) === JSON.stringify(workspaces)) return;
  workspaces = next;
  draw();
});

localizePage();
workspaces = sanitizeWorkspaces((await chrome.storage.local.get("workspaces")).workspaces);
draw();
await drawOpenNow();
