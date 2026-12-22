// Tells Orbit when this page is an article, for reader view that opens by itself. Runs after
// Readability-readerable.js.

declare function isProbablyReaderable(page: Document): boolean;

(() => {
  // Front pages and lists hold long texts too, so the page has to call itself an article.
  const article =
    document.querySelector('meta[property="og:type"][content="article" i], meta[property="article:published_time"], [itemtype$="Article"], [itemtype$="BlogPosting"]') ??
    [...document.querySelectorAll('script[type="application/ld+json"]')].find((data) => /"@type"\s*:\s*\[?\s*"(\w*Article|BlogPosting)"/.test(data.textContent ?? ""));
  if (location.pathname !== "/" && article && isProbablyReaderable(document)) void chrome.runtime.sendMessage({ type: "article-found" }).catch(() => {});
})();
