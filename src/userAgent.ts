/**
 * Sent on every outbound fetch this Worker makes (figure images, evidence
 * HEAD checks). Found the hard way: Wikipedia/Wikimedia — DESIGN.md's own
 * example source for correctly-sized figure URLs — returns 403 on requests
 * with no `User-Agent` at all, which is what Cloudflare Workers' `fetch()`
 * sends by default. Without this, every citation to Wikipedia would fail
 * `E_DEAD_SOURCE` and every Wikimedia figure would fail `E_FIGURE_FETCH`.
 */
export const OUTBOUND_USER_AGENT = "kindle-digest/0.1 (single-user personal research digest tool)";
