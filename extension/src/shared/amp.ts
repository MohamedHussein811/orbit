// Leaving AMP pages: publishers mark each AMP copy and name the page it was made from.

/** The publisher's page an AMP copy at |current| names, or null when there is nowhere better to go. */
export function publisherPage(current: string, canonical: string | null): string | null {
  if (!canonical) return null;
  try {
    const from = new URL(current);
    const to = new URL(canonical, from);
    if ((to.protocol !== "https:" && to.protocol !== "http:") || to.username || to.password) return null;
    to.hash = "";
    from.hash = "";
    return to.href === from.href ? null : to.href;
  } catch {
    return null;
  }
}

/** Some sites send phones from the publisher's page straight back to the AMP copy. */
export const AMP_RETURN_MS = 10_000;

/** Remembers where each tab was sent, so a tab that comes straight back stays on the AMP copy. */
export class AmpExits {
  #tabs = new Map<number, { url: string; at: number }>();

  allow(tabId: number, url: string, now: number): boolean {
    const last = this.#tabs.get(tabId);
    this.#tabs.set(tabId, { url, at: now });
    return !last || last.url !== url || now - last.at > AMP_RETURN_MS;
  }

  forget(tabId: number): void {
    this.#tabs.delete(tabId);
  }
}
