/** Public directory metadata only. Never fetch, import or execute a listed server here. */
export function registrySearch(term: string, cursor?: unknown) {
  const clean = term.trim();
  if (!/^[a-z0-9][a-z0-9 /._-]{1,63}$/i.test(clean)) throw new Error("invalid search");
  const url = new URL("https://registry.modelcontextprotocol.io/v0.1/servers");
  url.searchParams.set("search", clean);
  url.searchParams.set("limit", "40");
  url.searchParams.set("version", "latest");
  if (cursor !== undefined) {
    if (!validCursor(cursor)) throw new Error("invalid cursor");
    url.searchParams.set("cursor",cursor);
  }
  return url;
}
export function validCursor(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9._/+:-]{1,250}$/i.test(value);
}
export function registryResults(input: unknown) {
  const servers = (input as { servers?: unknown })?.servers;
  if (!Array.isArray(servers)) throw new Error("invalid catalog");
  const found = new Map<string, { name: string; url: string; host: string }>();
  for (const row of servers.slice(0,40)) {
    const meta = row?._meta?.["io.modelcontextprotocol.registry/official"];
    const server = row?.server;
    if (meta?.status !== "active" || meta.isLatest !== true || typeof server?.name !== "string"
      || !/^[a-z0-9.-]+\/[a-z0-9._-]+$/i.test(server.name) || server.name.length > 100 || !Array.isArray(server.remotes)) continue;
    for (const item of server.remotes.slice(0,5)) {
      if (item?.type !== "streamable-http" || typeof item.url !== "string" || item.headers?.length
        || !/^https:\/\/[a-z0-9.-]+(?:\/[a-z0-9._~/-]*)?$/i.test(item.url) || item.url.length > 350) continue;
      const url = URL.parse(item.url);
      if (!url || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname)
        || /\.(internal|localhost|local|lan|home|invalid|test)$/.test(url.hostname)
        || url.hostname.includes("xn--") || url.hostname.includes("..") || /\/\.{1,2}(?:\/|$)/.test(item.url)) continue;
      if (!found.has(url.href)) found.set(url.href, {name:server.name,url:url.href,host:url.hostname});

    }
  }
  return [...found.values()];
}
