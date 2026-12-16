/**
 * Design Studio — pictures. The free path always comes first and always works: a picture from the computer, or one of
 * the house's Higgsfield artworks (static files of the app: no call, no cost). The AI picture is OPTIONAL: its status
 * says whether a picture service is set up (else « à configurer » with where to do it), the estimated cost is shown,
 * and each generation needs its own tick « I accept up to X $ for this picture » — the tick resets after every call.
 * A Higgsfield account connected to a bot is shown too: the bot uses it from the chat, with its own price card.
 */
import { useEffect, useState } from "react";
import { useStore } from "../../store";
import { useT } from "../../i18n";
import { useDesignApi, errText, fileToDataUrl, type DesignFull, type ImageStatus } from "./designApi";
import { makeNode, type DesignDocData, type DesignNode } from "./designModel.ts";
import type { SystemTokens } from "./designTemplates.ts";

const ART = ["xfield-light-1200", "xfield-dark-1200", "card-lavender-800", "card-mint-800"];

export function DesignImagePanel({ doc, design, tokens, onAdd }: { doc: DesignDocData; design: DesignFull; tokens: SystemTokens; onAdd: (n: DesignNode) => void }) {
  const t = useT();
  const designApi=useDesignApi();
  const bots = Object.values(useStore((s) => s.bots)).filter((b) => b.kind === "agent");
  const [status, setStatus] = useState<ImageStatus | null>(null);
  const [prompt, setPrompt] = useState("");
  const [botId, setBotId] = useState(design.botId ?? bots[0]?.id ?? "");
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => { designApi.imageStatus().then(setStatus).catch(() => setStatus(null)); }, [designApi]);
  const defaults = { fill: tokens.accent, text: "", fontFamily: tokens.fontBody };

  const place = (src: string, w: number, h: number, name: string) => {
    const s = Math.min(1, (doc.width * 0.8) / w, (doc.height * 0.8) / h);
    onAdd(makeNode("image", doc, defaults, { name, src, w: Math.round(w * s), h: Math.round(h * s), x: Math.round((doc.width - w * s) / 2), y: Math.round((doc.height - h * s) / 2) }));
  };
  const art = async (name: string) => {
    try { const blob = await (await fetch(`/xfield/${name}.webp`)).blob(); const r = await fileToDataUrl(blob); place(r.src, r.w, r.h, name); }
    catch { setMsg(t("design.err.generic")); }
  };
  const generate = async () => {
    if (!status || !accept) return;
    setBusy(true); setMsg("");
    try {
      const r = await designApi.generateImage({ prompt, botId, confirm: true, acceptUsd: status.cost.usd, nonce: String(Date.now()) });
      const img = new Image();
      img.onload = () => place(r.src, img.naturalWidth, img.naturalHeight, prompt.slice(0, 40));
      img.src = r.src;
      setMsg(t("design.image.done"));
    } catch (e) { setMsg(errText(t, e)); } finally { setBusy(false); setAccept(false); }
  };

  return (
    <div className="ds-image">
      <h3 className="ds-h3">{t("design.image.free")} <span className="ds-pill is-ok">{t("design.free")}</span></h3>
      <label className="ds-btn ds-file">{t("design.image.upload")}
        <input type="file" accept="image/png,image/jpeg,image/webp" className="ds-sr" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { const r = await fileToDataUrl(f); place(r.src, r.w, r.h, f.name.slice(0, 60)); } }} />
      </label>
      <p className="ds-muted">{t("design.image.art")}</p>
      <div className="ds-art">
        {ART.map((a) => <button key={a} type="button" className="ds-art-btn" onClick={() => void art(a)} aria-label={t("design.image.artAdd", { name: a })}><img src={`/xfield/${a}.webp`} alt="" loading="lazy" /></button>)}
      </div>
      <h3 className="ds-h3">{t("design.image.ai")} <span className="ds-pill is-warn">{t("design.image.optional")}</span></h3>
      {!status ? <p className="ds-muted">{t("design.loading")}</p> : !status.configured ? (
        <div className="ds-note is-warn"><p><strong>{t("design.image.unconfigured")}</strong></p><p>{t("design.image.howto")}</p></div>
      ) : (
        <>
          <p className="ds-muted">{t("design.image.service", { model: status.model ?? "" })} — {status.cost.known ? t("design.image.cost.known", { usd: status.cost.usd.toFixed(2) }) : t("design.image.cost.ceiling", { usd: status.cost.usd.toFixed(2) })}</p>
          <label className="ds-field"><span className="ds-label">{t("design.image.prompt")}</span><textarea className="ds-input" rows={3} maxLength={1500} value={prompt} onChange={(e) => setPrompt(e.target.value)} /></label>
          <label className="ds-field"><span className="ds-label">{t("design.image.bot")}</span>
            <select className="ds-input" value={botId} onChange={(e) => setBotId(e.target.value)}>{bots.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          </label>
          <label className="ds-check"><input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} />{t("design.image.accept", { usd: status.cost.usd.toFixed(2) })}</label>
          <button type="button" className="ds-btn is-primary" disabled={!accept || !prompt.trim() || !botId || busy} aria-busy={busy} onClick={() => void generate()}>{t("design.image.generate", { usd: status.cost.usd.toFixed(2) })}</button>
        </>
      )}
      <p className="ds-muted">{status?.higgsfield ? t("design.image.higgsfield.on") : t("design.image.higgsfield.off")}</p>
      {msg && <p className="ds-note" role="status">{msg}</p>}
    </div>
  );
}
