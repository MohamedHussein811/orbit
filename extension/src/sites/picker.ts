// The element picker: the person points at something on the page and Orbit hides it there from then
// on. Started from the Shields panel. The background script hands over the styles first.

(() => {
  const shared = globalThis as unknown as { orbitPickerCss?: string; orbitPicker?: () => void };
  shared.orbitPicker?.();

  const text = (key: string, ...values: string[]) => chrome.i18n.getMessage(key, values);
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "closed" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(shared.orbitPickerCss ?? "");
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
  const boxes = make("div");
  const surface = make("div", { className: "surface" });
  const note = make("p", { textContent: text("pickHint") });
  note.setAttribute("role", "status");
  const shown = make("code", { dir: "ltr" });
  const similarBox = make("input", { type: "checkbox" });
  const similarRow = make("label", { hidden: true }, similarBox, make("span", { textContent: text("pickSimilar") }));
  const larger = make("button", { type: "button", textContent: text("pickLarger") });
  const smaller = make("button", { type: "button", textContent: text("pickSmaller") });
  const sizes = make("div", { className: "row", hidden: true }, larger, smaller);
  const hide = make("button", { type: "button", className: "main", textContent: text("pickHide"), hidden: true });
  const cancel = make("button", { type: "button", textContent: text("cancel") });
  const panel = make("div", { className: "panel" }, note, shown, similarRow, sizes, make("div", { className: "row" }, cancel, hide));
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", text("pickElement"));
  root.append(surface, boxes, panel);

  let chosen: Element | null = null;
  let inner: Element[] = [];

  // Names that look generated change with every visit, so they are left out.
  const lasting = (name: string) => name.length < 40 && /^-?[A-Za-z_][\w-]*$/.test(name) && !/\d{3,}|[0-9a-f]{8,}/i.test(name);
  const find = (selector: string): Element[] => {
    try {
      return [...document.querySelectorAll(selector)].filter((element) => element !== host);
    } catch {
      return [];
    }
  };
  const named = (element: Element): string => {
    if (lasting(element.id)) return `#${CSS.escape(element.id)}`;
    const classes = [...element.classList].filter(lasting).slice(0, 3);
    return element.localName + classes.map((name) => `.${CSS.escape(name)}`).join("");
  };

  /** A selector for this element alone, as short as it can be. */
  function only(element: Element): string {
    let selector = "";
    for (let node: Element | null = element; node && node !== document.documentElement; node = node.parentElement) {
      let own = named(node);
      const twins = [...(node.parentElement?.children ?? [])].filter((other) => other.matches(own));
      if (twins.length > 1) own += `:nth-of-type(${[...node.parentElement!.children].filter((other) => other.localName === node!.localName).indexOf(node) + 1})`;
      selector = selector ? `${own} > ${selector}` : own;
      if (find(selector).length === 1) break;
    }
    return selector;
  }

  /** A selector for every element of the same kind, when the page has more than one. */
  function similar(element: Element): string | null {
    const selector = named(element);
    return /[.]/.test(selector) && find(selector).length > 1 ? selector : null;
  }

  const allowed = (element: Element | null | undefined): element is Element => Boolean(element) && element !== document.documentElement && element !== document.body;
  const at = (x: number, y: number) => document.elementsFromPoint(x, y).find((element) => element !== host && allowed(element)) ?? null;
  const selector = () => (chosen ? (similarBox.checked && similar(chosen)) || only(chosen) : "");

  function outline(elements: readonly Element[]): void {
    boxes.replaceChildren(
      ...elements.slice(0, 100).map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        const box = make("div", { className: "box" });
        Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
        return box;
      }),
    );
  }

  function draw(): void {
    if (!chosen) return;
    const matches = find(selector());
    outline(matches);
    shown.textContent = selector();
    note.textContent = matches.length === 1 ? text("pickOne") : text("pickMany", matches.length.toLocaleString());
    similarRow.hidden = !similar(chosen);
    sizes.hidden = hide.hidden = false;
    larger.disabled = !allowed(chosen.parentElement);
    smaller.disabled = inner.length === 0;
    const { top, bottom } = chosen.getBoundingClientRect();
    panel.classList.toggle("top", bottom > innerHeight - panel.offsetHeight - 32 && top > panel.offsetHeight + 32);
  }

  function choose(element: Element | null, from: Element[] = []): void {
    if (!allowed(element)) return;
    chosen = element;
    inner = from;
    similarBox.checked = false;
    draw();
  }

  const redraw = () => requestAnimationFrame(draw);
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    close();
  };
  function close(): void {
    removeEventListener("keydown", onKey, true);
    removeEventListener("scroll", redraw, true);
    removeEventListener("resize", redraw);
    host.remove();
    delete shared.orbitPicker;
  }

  surface.addEventListener("pointermove", ({ clientX, clientY }) => {
    if (chosen) return;
    const element = at(clientX, clientY);
    outline(element ? [element] : []);
  });
  host.addEventListener("click", (event) => {
    event.stopPropagation();
  });
  surface.addEventListener("click", ({ clientX, clientY }) => choose(at(clientX, clientY)));
  larger.onclick = () => chosen && choose(chosen.parentElement, [...inner, chosen]);
  smaller.onclick = () => choose(inner.at(-1) ?? null, inner.slice(0, -1));
  similarBox.onchange = draw;
  cancel.onclick = close;
  hide.onclick = async () => {
    hide.disabled = true;
    const reply = (await chrome.runtime.sendMessage({ type: "hide-element", selector: selector() }).catch(() => undefined)) as { ok?: boolean } | undefined;
    if (reply?.ok) return close();
    hide.disabled = false;
    note.textContent = text("optionsFailed");
  };

  addEventListener("keydown", onKey, true);
  addEventListener("scroll", redraw, { capture: true, passive: true });
  addEventListener("resize", redraw);
  document.documentElement.append(host);
  host.showPopover();
  cancel.focus();
  shared.orbitPicker = close;
})();
