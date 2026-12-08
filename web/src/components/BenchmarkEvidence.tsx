import { benchmarkEvidence, benchmarkEvidenceDate, benchmarkRunUrl } from "../lib/benchmarkEvidence";
import { useStore } from "../store";
import { sideText } from "../i18n";

const TEXT = {
  fr: {
    title: "Qualification des laboratoires", snapshot: "Relevé GitHub historique, non actualisé automatiquement",
    mode: "Type de preuve", status: "État", source: "Preuve", module: "Module", none: "Non disponible",
    synthetic: "Simulation", "native-scripted": "Code natif, données fictives", live: "Modèle réel",
    passed: "Réussi", pending: "En attente", "not-run": "Non exécuté",
    caveat: "Les résultats CI ne sont pas des scores de modèles. Aucun coût, score ou temps de réponse non mesuré n'est affiché."
  },
  en: {
    title: "Laboratory qualification", snapshot: "Historical GitHub snapshot, not automatically refreshed",
    mode: "Evidence type", status: "Status", source: "Evidence", module: "Module", none: "Unavailable",
    synthetic: "Simulation", "native-scripted": "Native code, fictional data", live: "Real model",
    passed: "Passed", pending: "Pending", "not-run": "Not run",
    caveat: "CI results are not model scores. Unmeasured cost, scores and response times are not displayed."
  },
};

export function BenchmarkEvidence() {
  const locale = useStore(s => s.locale);
  const labels = sideText("benchmarkEvidence", TEXT, locale);
  return <section className="benchmark-evidence" aria-label={labels.title}>
    <h4>{labels.title}</h4>
    <p className="muted small">{labels.snapshot} · {benchmarkEvidenceDate}</p>
    <p className="muted small">{labels.caveat}</p>
    <div className="table-wrap"><table className="table"><thead><tr>
      <th scope="col">{labels.module}</th><th scope="col">{labels.mode}</th><th scope="col">{labels.status}</th><th scope="col">{labels.source}</th>
    </tr></thead><tbody>{benchmarkEvidence.map(row => <tr key={row.id}>
      <th scope="row">{row.label}</th><td>{labels[row.mode]}</td><td>{labels[row.status]}</td>
      <td>{row.runId === null ? labels.none : <a href={benchmarkRunUrl(row.runId)} target="_blank" rel="noopener noreferrer">#{row.runId}<br/><code>{row.revision?.slice(0,7)}</code></a>}</td>
    </tr>)}</tbody></table></div>
  </section>;
}
