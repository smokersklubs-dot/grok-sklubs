/** Social Studio — campaigns: a name, a goal, a pastel colour (seen on the calendar), dates, and their posts. */
import { useState } from "react";
import { errText } from "../../api";
import { useSocialApi } from "./socialApi";
import { intlLocale, useT, type Key } from "../../i18n";
import { Icon } from "../Icon";
import { postDisplay } from "./deliveryState";
import { EmptyState, StatusPill } from "./SocialBits";
import type { Campaign, Post } from "./socialApi";

const COLORS = ["lavender", "rose", "mint", "sky", "peach"] as const;

export function SocialCampaigns({ campaigns, posts, onChanged, onOpen }: { campaigns: Campaign[]; posts: Post[]; onChanged: (n: string) => void; onOpen: (p: Post) => void }) {
  const t = useT();
  const api=useSocialApi();
  const loc = intlLocale();
  const [form, setForm] = useState({ name: "", goal: "", color: "lavender", startsAt: "", endsAt: "" });
  const [error, setError] = useState("");
  const [open, setOpen] = useState("");
  const create = async () => {
    setError("");
    try { await api("POST", "/social/campaigns", form); setForm({ name: "", goal: "", color: "lavender", startsAt: "", endsAt: "" }); onChanged(t("social.notice.campaign")); } catch (e) { setError(errText(e)); }
  };
  const remove = async (c: Campaign) => { if (window.confirm(t("social.confirm.campaign", { name: c.name }))) { try { await api("DELETE", `/social/campaigns/${c.id}`); onChanged(t("social.notice.campaignDeleted")); } catch (e) { setError(errText(e)); } } };
  return (
    <section className="home-section" aria-labelledby="sx-camp-title">
      <div className="home-section-head"><h2 id="sx-camp-title"><Icon name="target" size={18} />{t("social.campaigns.title")}</h2></div>
      <form className="sx-camp-form" onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <label className="sx-field"><span>{t("social.campaigns.name")}</span><input className="input" required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label className="sx-field"><span>{t("social.campaigns.goal")}</span><input className="input" maxLength={1000} value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} /></label>
        <label className="sx-field"><span>{t("social.campaigns.from")}</span><input className="input" type="date" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} /></label>
        <label className="sx-field"><span>{t("social.campaigns.to")}</span><input className="input" type="date" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} /></label>
        <fieldset className="sx-colors"><legend>{t("social.campaigns.color")}</legend>
          {COLORS.map((c) => <label key={c} className={`sx-color sx-camp-${c}`}><input type="radio" name="sx-color" checked={form.color === c} onChange={() => setForm({ ...form, color: c })} /><span>{t(`social.color.${c}` as Key)}</span></label>)}
        </fieldset>
        <button type="submit" className="btn btn-small btn-primary"><Icon name="plus" size={14} />{t("social.campaigns.create")}</button>
      </form>
      {error && <p className="sx-error" role="alert">{error}</p>}
      {campaigns.length === 0 ? <EmptyState icon="missions" title={t("social.campaigns.empty")} /> : (
        <ul className="sx-camp-list">
          {campaigns.map((c) => {
            const mine = posts.filter((p) => p.campaignId === c.id);
            return (
              <li key={c.id} className={`sx-camp sx-camp-${c.color}`}>
                <div className="sx-row">
                  <button type="button" className="sx-camp-name" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? "" : c.id)}><strong>{c.name}</strong></button>
                  <span className="muted">{t("social.campaigns.posts", { n: mine.length })}</span>
                  {c.startsAt && <span className="muted">{new Date(c.startsAt).toLocaleDateString(loc)}{c.endsAt ? ` – ${new Date(c.endsAt).toLocaleDateString(loc)}` : ""}</span>}
                  <span className="sx-spacer" />
                  <button type="button" className="btn btn-small btn-ghost" onClick={() => void remove(c)} aria-label={t("social.campaigns.delete", { name: c.name })}><Icon name="trash" size={14} /></button>
                </div>
                {c.goal && <p className="muted">{c.goal}</p>}
                {open === c.id && <ul className="sx-camp-posts">{mine.map((p) => <li key={p.id}><button type="button" className="sx-link" onClick={() => onOpen(p)}>{p.title || p.text.slice(0, 70)}</button><StatusPill status={postDisplay(p)} /></li>)}</ul>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
