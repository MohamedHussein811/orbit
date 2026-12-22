// Reader view: the article of this page by itself, over the page. Runs after Readability.js. The
// background script hands over the styles and the settings first. The result says whether the page
// has an article.

interface ReaderArticle {
  title: string | null;
  byline: string | null;
  siteName: string | null;
  content: string | null;
  textContent: string | null;
  lang: string | null;
  dir: string | null;
}
declare class Readability {
  constructor(page: Document, options?: object);
  parse(): ReaderArticle | null;
}

(() => {
  type Settings = { auto: boolean; except: string[]; theme: string; font: string; size: number };
  const shared = globalThis as unknown as { orbitReader?: { css: string; settings: Settings; host: string; remember: boolean; sizes: [number, number] }; orbitReaderOpen?: boolean };
  const given = shared.orbitReader;
  delete shared.orbitReader;
  if (!given) return false;
  if (shared.orbitReaderOpen) return true;

  const article = new Readability(document.cloneNode(true) as Document).parse();
  if (!article?.content || (article.textContent ?? "").trim().length < 200) return false;

  const text = (key: string, ...values: string[]) => chrome.i18n.getMessage(key, values);
  const settings = given.settings;
  const [smallest, largest] = given.sizes;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: Node[]): HTMLElementTagNameMap[K] => {
    const element: HTMLElement = document.createElement(tag);
    Object.assign(element, props);
    element.append(...children);
    return element as HTMLElementTagNameMap[K];
  };

  const dialog = make("dialog");
  dialog.style.cssText = "all: initial !important; position: fixed !important; inset: 0 !important; display: block !important; width: 100% !important; height: 100% !important; max-width: none !important; max-height: none !important;";
  const host = make("div");
  host.style.cssText = "all: initial !important; display: block !important; height: 100% !important;";
  const root = host.attachShadow({ mode: "closed" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(given.css);
  root.adoptedStyleSheets = [sheet];
  host.dir = text("@@bidi_dir") || "ltr";
  dialog.append(host);
  dialog.setAttribute("aria-label", text("readerView"));

  const elements = "a abbr article aside audio b blockquote br caption cite code col colgroup dd del details dfn div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i img ins kbd li mark math mfrac mi mn mo mover mrow ms mspace msqrt mstyle msub msubsup msup mtable mtd mtext mtr munder munderover ol p picture pre q rp rt ruby s samp section small source span strong sub summary sup table tbody td tfoot th thead time tr track u ul var video wbr".split(" ");
  const attributes = "href src srcset sizes alt title id dir lang colspan rowspan scope start reversed value datetime cite controls poster media type width height open kind srclang label".split(" ");
  const body = make("div", { className: "body" }) as HTMLDivElement & { setHTML(html: string, options: object): void };
  body.setHTML(article.content, { sanitizer: { elements, attributes, comments: false } });
  for (const media of body.querySelectorAll<HTMLMediaElement>("video, audio")) media.controls = true;

  // The page's own heading, when its title is that heading with the site's name added.
  const words = (element: Element) => (element.textContent ?? "").replace(/\s+/g, " ").trim();
  const named = article.title || document.title;
  const title = [...document.querySelectorAll("h1")].map(words).find((heading) => heading.length > 3 && named.includes(heading)) ?? named;
  const first = body.querySelector("h1, h2");
  if (first && words(first) === title) first.remove();

  const language = article.lang || document.documentElement.lang;
  const letters = (article.textContent ?? "").trim();
  const minutes = Math.max(1, Math.round(/^(zh|ja|ko|th)/i.test(language) ? letters.length / 450 : letters.split(/\s+/).length / 220));
  const facts = [article.byline?.trim(), text("readerTime", minutes.toLocaleString(chrome.i18n.getUILanguage()))].filter((fact) => fact !== undefined && fact !== "");
  const page = make(
    "article",
    { className: "page", lang: language, dir: article.dir || getComputedStyle(document.body).direction },
    make("header", {}, make("p", { className: "from", textContent: article.siteName?.trim() || location.hostname.replace(/^www\./, "") }), make("h1", { textContent: title }), make("p", { className: "facts" }, ...facts.map((textContent) => make("bdi", { textContent })))),
    body,
  );

  const save = () => void chrome.runtime.sendMessage({ type: "set-reader", settings }).catch(() => {});
  const show = () => {
    const dark = settings.theme === "dark" || (settings.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
    host.dataset.theme = dark ? "dark" : "light";
    host.dataset.paper = settings.theme;
    host.dataset.font = settings.font;
    page.style.fontSize = `${settings.size}px`;
    smaller.disabled = settings.size <= smallest;
    larger.disabled = settings.size >= largest;
    for (const button of choices) button.setAttribute("aria-pressed", String(settings[button.name as "theme" | "font"] === button.value));
    notHere.checked = settings.except.includes(given.host);
    notHereRow.hidden = !settings.auto || !given.remember;
  };
  const change = (changes: Partial<Settings>) => {
    Object.assign(settings, changes);
    show();
    save();
  };
  const resize = (by: number) => () => change({ size: Math.min(largest, Math.max(smallest, settings.size + by)) });
  const smaller = make("button", { type: "button", dir: "ltr", textContent: "A−", title: text("readerSmaller"), onclick: resize(-1) });
  const larger = make("button", { type: "button", dir: "ltr", textContent: "A+", title: text("readerLarger"), onclick: resize(1) });
  const choice = (name: "theme" | "font", value: string, key: string) => make("button", { type: "button", name, value, textContent: text(key), onclick: () => change({ [name]: value }) });
  const themes = [choice("theme", "auto", "readerAuto"), choice("theme", "light", "readerLight"), choice("theme", "sepia", "readerSepia"), choice("theme", "dark", "readerDark")];
  const fonts = [choice("font", "sans", "readerSans"), choice("font", "serif", "readerSerif")];
  const choices = [...themes, ...fonts];
  const always = make("input", { type: "checkbox", checked: settings.auto, onchange: () => change({ auto: always.checked }) });
  const notHere = make("input", { type: "checkbox", onchange: () => change({ except: notHere.checked ? [...settings.except, given.host] : settings.except.filter((site) => site !== given.host) }) });
  const notHereRow = make("label", {}, notHere, make("span", { textContent: text("readerNotHere", given.host) }));
  const look = make(
    "details",
    {},
    make("summary", { textContent: text("readerLook") }),
    make("div", { className: "panel" }, make("div", { className: "row" }, smaller, larger), make("div", { className: "row" }, ...themes), make("div", { className: "row" }, ...fonts), make("label", {}, always, make("span", { textContent: text("readerAlways") })), notHereRow),
  );
  const leave = make("button", { type: "button", textContent: text("readerClose") });
  const scroller = make("div", { className: "scroller", tabIndex: -1 }, make("div", { className: "bar" }, leave, look), page);
  root.append(scroller);

  const overflow = document.documentElement.style.overflow;
  const close = () => {
    document.documentElement.style.overflow = overflow;
    delete shared.orbitReaderOpen;
    dialog.remove();
  };
  leave.onclick = close;
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  // Links to a part of this article lead there in reader view.
  body.addEventListener("click", (event) => {
    const link = (event.target as Element).closest("a");
    if (!link?.hash || link.href.split("#")[0] !== location.href.split("#")[0]) return;
    event.preventDefault();
    root.getElementById(decodeURIComponent(link.hash.slice(1)))?.scrollIntoView();
  });
  for (const type of ["keydown", "keyup", "keypress", "click"]) dialog.addEventListener(type, (event) => event.stopPropagation());

  show();
  document.documentElement.append(dialog);
  document.documentElement.style.overflow = "hidden";
  dialog.showModal();
  scroller.focus();
  shared.orbitReaderOpen = true;
  return true;
})();
