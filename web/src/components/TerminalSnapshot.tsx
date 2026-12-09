import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";

/** Read-only snapshot renderer. Owner input still goes through the native authenticated form.
 * No xterm onData, attach addon, external URL handlers or direct websocket. */
export default function TerminalSnapshot({ output, label }: { output: string; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<Terminal | null>(null);
  useEffect(() => {
    if (!host.current) return;
    const term = new Terminal({ cols: 100, rows: 16, scrollback: 250, convertEol: true,
      disableStdin: true, cursorBlink: false, cursorInactiveStyle: "none", fontSize: 12 });
    instance.current = term;
    term.open(host.current);
    return () => { instance.current = null; term.dispose(); };
  }, []);
  useEffect(() => {
    // Defense in depth: only text and numeric SGR, never clipboard/OSC or terminal responses.
    const styled = output.slice(-48_000).replace(/\x1b\[[0-9;:]{0,64}m|[\x00-\x08\x0b-\x1f\x7f-\x9f]/g,
      m => m.startsWith("\x1b[") ? m : "");
    instance.current?.write("\x1bc" + styled + "\x1b[0m\x1b[?25l");
  }, [output]);
  return <div aria-label={label} role="region" style={{ maxWidth: "100%", overflowX: "auto" }}>
    <div ref={host} style={{ minWidth: 760 }} />
  </div>;
}
