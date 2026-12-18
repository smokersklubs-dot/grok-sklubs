/** « Tarifs »: the server's real plans (GET /api/public/landing), cheapest first; one button per plan to sign up. */
import { euros, tn, useT } from "../../i18n";
import type { HostedPlan } from "../../types";
import { Heading } from "./kit";

function PlanCard({ p, loc, onPick, featured }: { p: HostedPlan; loc: string; onPick: () => void; featured: boolean }) {
  const t = useT();
  const fr = loc === "fr";
  const free = p.priceEur === 0;
  const lines: string[] = [
    p.kind === "byok" ? t("lp.price.ownKeys") : p.aiBudgetEur > 0 ? t("lp.price.budget", { n: p.aiBudgetEur }) : t("ln.plan.freeModel"),
    p.maxBots === null ? t("ln.plan.botsAny") : tn("lp.price.bots", p.maxBots),
    tn("ln.plan.pcAt", p.maxAwakeComputers ?? 1),
    ...(p.maxRoutines !== null ? [t("lp.price.routines", { n: p.maxRoutines })] : []),
    ...(p.storageGb !== null ? [t("lp.price.storage", { n: p.storageGb })] : []),
    ...(p.sharedAgents ? [t("lp.price.shared")] : []),
    ...(p.meetings ? [t("lp.price.meetings")] : []),
  ];
  return (
    <article className={`lx-card lx-pr ln-reveal${featured ? " is-pop" : ""}`}>
      {free && <span className="lx-tagp">{t("ln.plan.start")}</span>}
      <h3>{fr ? p.nameFr : p.nameEn}</h3>
      <p className="lx-amt">{euros(p.priceEur, loc, p.priceEur % 1 ? 2 : 0)} <small>{t("lp.price.perMonth")}</small></p>
      <p className="lx-pr-d">{fr ? p.descriptionFr : p.descriptionEn}</p>
      <ul>{lines.map((l) => <li key={l}>{l}</li>)}</ul>
      <button type="button" className={`lx-btn${featured ? " is-light" : free ? "" : " is-o"}`} onClick={onPick}>{t(free ? "lp.price.chooseFree" : "lp.price.choose")}</button>
    </article>
  );
}

export function Plans({ plans, loc, pricing, onPick }: { plans: HostedPlan[]; loc: string; pricing?: string; onPick: (id: string) => void }) {
  const t = useT();
  const featured = plans.length > 2 ? plans[1].id : "";
  return (
    <section id="plans" className="lx-sec is-pearl2" aria-labelledby="lx-plans-t">
      <div className="lx-wrap">
        <Heading id="lx-plans-t" eyebrow={t("ln.plans.kicker")} title={t("lx.plans.title")} grad={t("lx.plans.grad")} lead={plans.every((p) => (p.maxAwakeComputers ?? 1) <= 1) ? t("ln.plans.sub") : t("lx.plans.lead")} />
        <div className="lx-prices">{plans.map((p) => <PlanCard key={p.id} p={p} loc={loc} featured={p.id === featured} onPick={() => onPick(p.id)} />)}</div>
        {pricing && <p className="lx-fine is-center"><a href={pricing}>{t("lp.price.all")}</a></p>}
      </div>
    </section>
  );
}
