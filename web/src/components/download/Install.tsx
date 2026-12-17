/**
 * « Installer »: three steps per system, in tabs (arrow keys move between them), the visitor's own system first. The
 * Linux one-line command is shown only when the server lists one (GET /api/downloads `install`); otherwise the real
 * package steps. Windows and macOS say what their first-launch warning looks like (the apps are not signed yet).
 */
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useT, type Key } from "../../i18n";
import { installFor } from "../../lib/downloads";
import type { Os } from "../../lib/platform";
import type { AppDownloads } from "../../types";
import { CopyLine } from "../DownloadPlatforms";
import { Heading, useLt } from "../landing/kit";

type Tab = "win" | "mac" | "linux" | "mobile";
const TABS: [Tab, Key][] = [["win", "dl.os.windows"], ["mac", "dl.os.mac"], ["linux", "dl.os.linux"], ["mobile", "dlx.inst.mobile"]];
const tabFor = (os: Os | null): Tab => (os === "mac" ? "mac" : os === "linux" ? "linux" : os === "ios" || os === "android" ? "mobile" : "win");

export function Install({ data, os }: { data: AppDownloads | null | undefined; os: Os | null }) {
  const t = useT();
  const lt = useLt();
  const [tab, setTab] = useState<Tab>(tabFor(os));
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const i = TABS.findIndex(([id]) => id === tab);
    const next = (i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length;
    setTab(TABS[next][0]);
    refs.current[next]?.focus();
  };
  const linux = installFor(data, "linux");
  const steps: Record<Tab, [string, string, ReactNode?][]> = {
    win: [[t("dlx.inst.w1t"), t("dlx.inst.w1")], [t("dlx.inst.w2t"), t("dl.ss.s2") + " " + t("dl.ss.s3"), <p key="n" className="dlx-note">{t("dlx.inst.w2n")}</p>], [t("dlx.inst.w3t"), lt("dlx.inst.w3")]],
    mac: [[t("dl.mac.s1t"), t("dl.mac.s1")], [t("dl.mac.s2t"), t("dl.mac.s2")], [t("dl.mac.s3t"), t("dl.mac.s3")]],
    linux: [
      [t("dlx.inst.l1t"), t("dlx.inst.l1")],
      [t("dlx.inst.l2t"), linux.length ? t("dlx.inst.l2cmd") : t("dl.linux.hint"), linux.length ? <div key="c" className="dlx-cmds">{linux.map((m) => <CopyLine key={m.command} command={m.command} label={m.method} />)}</div> : undefined],
      [lt("dlx.inst.l3t"), t("dlx.inst.l3")],
    ],
    mobile: [[t("dlx.inst.m1t"), lt("dlx.inst.m1")], [t("dlx.inst.m2t"), t("dlx.inst.m2")], [t("dlx.inst.m3t"), t("dlx.inst.m3")]],
  };
  return (
    <section id="installer" className="lx-sec" aria-labelledby="dl-inst-t">
      <div className="lx-wrap">
        <Heading id="dl-inst-t" eyebrow={t("dlx.inst.eyebrow")} title={t("dlx.inst.title")} grad={t("dlx.inst.grad")} />
        <div className="dlx-itabs" role="tablist" aria-label={t("dl.first.tabs")} onKeyDown={onKey}>
          {TABS.map(([id, k], i) => (
            <button key={id} ref={(el) => { refs.current[i] = el; }} type="button" role="tab" id={`dl-tab-${id}`} aria-controls="dl-steps" aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} className={tab === id ? "is-on" : ""} onClick={() => setTab(id)}>{t(k)}</button>
          ))}
        </div>
        <ol id="dl-steps" className="dlx-isteps" role="tabpanel" aria-labelledby={`dl-tab-${tab}`}>
          {steps[tab].map(([title, text, extra], i) => (
            <li key={`${tab}-${i}`} className="lx-card dlx-is"><span className="lx-num" aria-hidden="true">0{i + 1}</span><h3>{title}</h3><p>{text}</p>{extra}</li>
          ))}
        </ol>
      </div>
    </section>
  );
}
