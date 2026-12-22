// Saved copies of missing pages, from the Internet Archive's Wayback Machine. Orbit contacts it only
// when the person asks for a copy.

const LOCAL_NAME = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|example|invalid|home\.arpa|onion)$/i;

/** Where the archive keeps copies of |address|, or null for a page it cannot have, such as one on the person's own network. */
export function archiveAddress(address: string | undefined): string | null {
  if (!address || !URL.canParse(address)) return null;
  const url = new URL(address);
  if (!/^https?:$/.test(url.protocol)) return null;
  const host = url.hostname.replace(/\.$/, "");
  if (!host.includes(".") || /^[\d.]+$/.test(host) || LOCAL_NAME.test(host) || /(^|\.)archive\.org$/i.test(host)) return null;
  url.username = url.password = url.hash = "";
  return `https://web.archive.org/web/${url.href}`;
}
