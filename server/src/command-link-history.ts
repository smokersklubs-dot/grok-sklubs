import type { CommandExchange, CommandLink } from "./commandtypes.js";

/** Keep the most recent direct exchanges across both recipients, not just the first chat scanned.
 * The stable pair ID is unchanged; direction follows the latest committed message.
 */
export function addDirectExchange(link: CommandLink, exchange: CommandExchange, limit: number): void {
  link.count++;
  link.exchange.push(exchange);
  link.exchange.sort((a, b) => b.at - a.at || b.botId.localeCompare(a.botId) || b.seq - a.seq);
  link.exchange.length = Math.min(link.exchange.length, limit);
  const latest = link.exchange[0];
  if (latest) {
    link.from = latest.fromId;
    link.to = latest.toId;
    link.lastAt = latest.at;
  }
}
