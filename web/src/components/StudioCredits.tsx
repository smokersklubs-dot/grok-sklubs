import { t as tr } from "../i18n";

/**
 * The licences and authors the studio must credit, folded away at the bottom of the film settings (never on the
 * editing surface). Proper names are not translated. Sources: server/templates/moneyprinter/NOTICE and LICENSE,
 * docker/desktop/video-tools/package-lock.json, docker/piper/Dockerfile, docker-compose.vps.yml, docs/STUDIO-VIDEO.md.
 */
const credits = [
  { role: "studio.credits.render", name: "MoneyPrinterTurbo · © 2024 Harry", licence: "MIT", href: "https://github.com/harry0703/MoneyPrinterTurbo/tree/92e0f9a55b91e353565015aab74b7c50cc28f148" },
  { role: "studio.credits.timeline", name: "HyperFrames", licence: "Apache-2.0", href: "https://www.npmjs.com/package/hyperframes/v/0.10.15" },
  { role: "studio.credits.voice", name: "Piper · Open Home Foundation", licence: "GPL-3.0", href: "https://github.com/OHF-Voice/piper1-gpl" },
  { role: "studio.credits.subtitles", name: "whisper.cpp", licence: "MIT", href: "https://github.com/ggml-org/whisper.cpp" },
  { role: "studio.credits.rhythm", name: "librosa", licence: "ISC", href: "https://github.com/librosa/librosa" },
] as const;

export function StudioCredits() {
  return <details className="studio-credits">
    <summary>{tr("studio.credits")}</summary>
    <p>{tr("studio.credits.intro")}</p>
    <ul>
      {credits.map(c => <li key={c.name}>
        <span>{tr(c.role)}</span>
        <a href={c.href} target="_blank" rel="noreferrer noopener">{c.name}</a>
        <small>{c.licence}</small>
      </li>)}
    </ul>
    <p>{tr("studio.credits.animations")}</p>
  </details>;
}
