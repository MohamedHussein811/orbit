// Tells Orbit when the site answered that this page is missing (setting "Missing pages" on Orbit's
// privacy page).

(() => {
  const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  if (entry && [404, 410].includes(entry.responseStatus)) void chrome.runtime.sendMessage({ type: "page-missing" }).catch(() => {});
})();
