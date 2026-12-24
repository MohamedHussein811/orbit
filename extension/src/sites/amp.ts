// On an AMP copy of a page, opens the publisher's own page instead (setting "AMP pages" on
// Orbit's privacy page).

(() => {
  const root = document.documentElement;
  if (!root || !(root.hasAttribute("amp") || root.hasAttribute("\u26a1"))) return;

  let asked = false;
  const look = (): void => {
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"][href]')?.getAttribute("href");
    if (!canonical || asked) return;
    asked = true;
    observer.disconnect();
    chrome.runtime.sendMessage({ type: "leave-amp", canonical, url: location.href }).then(
      (target: unknown) => {
        if (typeof target === "string") location.replace(target);
      },
      () => {},
    );
  };
  const observer = new MutationObserver(look);
  observer.observe(root, { childList: true, subtree: true });
  addEventListener("DOMContentLoaded", () => {
    look();
    observer.disconnect();
  });
  look();
})();
