import { t as tr } from "../i18n";
import { studioUnavailable, type StudioUnavailableId } from "../../../server/src/studiounavailable";

/** What the studio cannot do here, said plainly with the reason; plain text, never a button that goes nowhere. */
export function StudioUnavailable({ id }: { id: StudioUnavailableId }) {
  if (!studioUnavailable.some(u => u.id === id)) return null;
  return <p className="studio-unavailable" data-unavailable={id}>
    <strong>{tr(`studio.unavailable.${id}.name`)}</strong> · {tr("studio.unavailable.label")} — {tr(`studio.unavailable.${id}.reason`)}
  </p>;
}
