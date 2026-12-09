/** Snapshot rendering may retain only bounded numeric SGR styling, never OSC, DCS,
 * cursor movement or other escape commands. Every other control character is removed. */
export function terminalDisplay(raw: string): { plain: string; styled: string } {
  const clean = (s: string) => s.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");
  const sgr = /\x1b\[[0-9;:]{0,64}m/g;
  const source = raw.slice(-48_000);
  let plain = "", styled = "", last = 0;
  for (const match of source.matchAll(sgr)) {
    const start = match.index ?? 0;
    const segment = clean(source.slice(last, start));
    plain += segment;
    styled += segment + match[0];
    last = start + match[0].length;
  }
  const tail = clean(source.slice(last));
  return { plain: plain + tail, styled: styled + tail };
}
