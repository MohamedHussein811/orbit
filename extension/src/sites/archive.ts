// On a missing page, offers to look for a saved copy. The background script hands over the styles
// and the address first. Nothing is sent before the person asks.

(() => {
  const shared = globalThis as unknown as { orbitArchive?: { css: string; address: string } };
  const given = shared.orbitArchive;
  delete shared.orbitArchive;
  if (!given) return;

  const text = (key: string) => chrome.i18n.getMessage(key);
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "closed" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(given.css);
  root.adoptedStyleSheets = [sheet];
  host.dataset.theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  host.dir = text("@@bidi_dir") || "ltr";
  host.popover = "manual";

  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: Node[]): HTMLElementTagNameMap[K] => {
    const element: HTMLElement = document.createElement(tag);
    Object.assign(element, props);
    element.append(...children);
    return element as HTMLElementTagNameMap[K];
  };
  const never = make("input", { type: "checkbox" });
  const look = make("button", { type: "button", className: "main", textContent: text("archiveLook") });
  const close = make("button", { type: "button", textContent: text("archiveClose") });
  const panel = make(
    "div",
    { className: "panel" },
    make("strong", { textContent: text("archiveCard") }),
    make("p", { textContent: text("archiveCardDetail") }),
    make("label", {}, never, make("span", { textContent: text("archiveNever") })),
    make("div", { className: "row" }, close, look),
  );
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", text("archiveCard"));
  root.append(panel);

  const done = () => {
    if (never.checked) void chrome.runtime.sendMessage({ type: "stop-archive-offers" }).catch(() => {});
    host.remove();
  };
  close.onclick = done;
  look.onclick = () => {
    done();
    location.assign(given.address);
  };
  host.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Escape") done();
  });
  host.addEventListener("click", (event) => event.stopPropagation());
  document.documentElement.append(host);
  host.showPopover();
})();
