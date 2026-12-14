/**
 * The links of the page that is open in a bot's own browser, read from the page itself (never from the model's words).
 * Same path as the layout measurement: a read-only expression run in an isolated world over CDP, by Playwright on a plain
 * server and by the CDP helper on a Linux computer (computer.ts screen.pageLinks). It only reads the document: it clicks
 * nothing, types nothing and follows nothing. Which of these links may be read is decided by agent/navdiscover.ts.
 */
export interface PageLinksAnswer { error?: string; url?: string; links?: { href: string; text: string }[] }

/** `expected`: the address of the page we mean; if the tab has moved elsewhere, nothing is read. */
export function linksExpression(expected: string): string {
  const want = new URL(expected);
  if (want.protocol !== "https:" || want.username || want.password) throw new Error("Give a public https page without credentials.");
  want.hash = "";
  return `(() => {
    if (location.href.split("#")[0] !== ${JSON.stringify(want.href)}) return { error: "The source page is no longer open." };
    const out = [];
    for (const a of document.querySelectorAll("a[href]")) {
      if (out.length >= 300) break;
      if (typeof a.href !== "string" || a.hasAttribute("download")) continue;
      if (!a.getClientRects().length) continue;
      const style = getComputedStyle(a);
      if (style.visibility === "hidden" || style.display === "none") continue;
      const text = (a.innerText || a.getAttribute("aria-label") || "").replace(/\\s+/g, " ").trim().slice(0, 120);
      out.push({ href: a.href, text });
    }
    return { url: location.href, links: out };
  })()`;
}
