import { platformSpecs, type StudioPlatform } from "../../../server/src/studioplatforms";

/** The zones the platform's own buttons and texts cover, drawn over the preview (the table of studioplatforms.ts). */
export function StudioSafeGuides({ platform }: { platform: StudioPlatform }) {
  const safe = platformSpecs[platform].safe;
  const pct = (n: number) => n * 100 + "%";
  return <div className="studio-safe-guides" aria-hidden="true" data-platform={platform}>
    <i className="is-top" style={{ height: pct(safe.top) }} />
    <i className="is-bottom" style={{ height: pct(safe.bottom) }} />
    <i className="is-side" style={{ top: pct(safe.top), bottom: pct(safe.bottom), width: pct(safe.right) }} />
    <i className="is-free" style={{ top: pct(safe.top), bottom: pct(safe.bottom), left: pct(safe.left), right: pct(safe.right) }} />
  </div>;
}
