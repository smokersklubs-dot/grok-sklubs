/**
 * Social Studio — one preview per chosen account, as that network will receive it: its own text (variant or common),
 * its counter against the network's limit, its media, and every problem the network would refuse (blocking) or that
 * deserves a look (ALT text missing…). The checks are server/src/social-text.ts, the same as on the server.
 */
import { useT } from "../../i18n";
import { Icon } from "../Icon";
import { NetworkLogo, issueText } from "./SocialBits";
import { countChars, validatePost, type Account, type NetworkInfo, type PostMedia, type Variant } from "./socialApi";

export interface Draft { title: string; text: string; link: string; firstComment: string; media: PostMedia[]; scheduledAt: string | null; variants: Record<string, Variant> }

export function payloadFor(d: Draft, accountId: string) {
  const v = d.variants[accountId] ?? {};
  return { text: v.text ?? d.text, title: (v.title ?? d.title) || undefined, link: d.link || undefined, firstComment: d.firstComment || undefined, options: v.options ?? {},
    media: d.media.map((m) => ({ url: m.url, kind: m.kind, mime: m.mime, alt: m.alt, name: m.name })), scheduledAt: d.scheduledAt };
}
export function checksFor(d: Draft, a: Account, n: NetworkInfo) {
  const caps = { ...n.caps, ...(a.meta.maxChars ? { maxChars: Number(a.meta.maxChars) } : {}) };
  const p = payloadFor(d, a.id);
  return { caps, payload: p, count: countChars(p.text, caps.counting), issues: validatePost(caps, p) };
}

export function SocialPreviews({ draft, accounts, networks }: { draft: Draft; accounts: Account[]; networks: NetworkInfo[] }) {
  const t = useT();
  if (!accounts.length) return <p className="dest-note"><Icon name="info" size={14} />{t("social.preview.none")}</p>;
  return (
    <div className="sx-previews">
      {accounts.map((a) => {
        const n = networks.find((x) => x.id === a.network);
        if (!n) return null;
        const { caps, payload, count, issues } = checksFor(draft, a, n);
        const over = count > caps.maxChars;
        return (
          <article key={a.id} className={`sx-preview sx-preview-${a.network}`} aria-label={t("social.preview.of", { network: n.label, handle: a.handle })}>
            <header className="sx-preview-head">
              <NetworkLogo id={a.network} size={26} />
              <span className="sx-preview-who"><strong>{a.displayName || a.handle}</strong><small>{a.handle}</small></span>
              <span className={`sx-count${over ? " is-over" : count > caps.maxChars * 0.9 ? " is-near" : ""}`} aria-live="polite">{t("social.preview.count", { n: count, max: caps.maxChars })}</span>
            </header>
            {payload.title && <p className="sx-preview-title">{payload.title}</p>}
            <p className="sx-preview-text">{over ? <>{[...payload.text].slice(0, caps.maxChars).join("")}<mark className="sx-overflow">{[...payload.text].slice(caps.maxChars).join("")}</mark></> : payload.text || <span className="muted">{t("social.preview.empty")}</span>}</p>
            {payload.link && <p className="sx-preview-link"><Icon name="external" size={13} />{payload.link}</p>}
            {payload.media.length > 0 && (
              <div className={`sx-preview-media n-${Math.min(payload.media.length, 4)}`}>
                {payload.media.slice(0, 4).map((m, i) => m.kind === "video"
                  ? <span key={i} className="sx-preview-video"><Icon name="film" size={20} /><small>{m.name}</small></span>
                  : <img key={i} src={m.url} alt={m.alt ?? ""} loading="lazy" />)}
              </div>
            )}
            {payload.firstComment && caps.firstComment && <p className="sx-preview-comment"><Icon name="chat" size={13} />{payload.firstComment}</p>}
            <p className="sx-preview-caps">
              {caps.nativeSchedule ? t("social.caps.nativeSchedule") : t("social.caps.ourSchedule")} · {t("social.caps.media", { n: caps.maxMedia })}
              {caps.requiresMedia ? ` · ${t(`social.caps.requires.${caps.requiresMedia}`)}` : ""}
            </p>
            {issues.length > 0 && (
              <ul className="sx-issues">
                {issues.map((i, k) => <li key={k} className={i.blocking ? "is-blocking" : ""}><Icon name={i.blocking ? "alert" : "info"} size={13} />{issueText(t, i.code, i.vars)}</li>)}
              </ul>
            )}
          </article>
        );
      })}
    </div>
  );
}
