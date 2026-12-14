import { useState } from "react";
import { StudioUnavailable } from "./StudioUnavailable";
import { t as tr } from "../i18n";
import { duration, type Story } from "../lib/studioStory";
import { platformSpecs, studioPlatforms, type StudioPlatform } from "../../../server/src/studioplatforms";
import { StudioPresetPicker } from "./StudioPresetPicker";
import { ErrorNote } from "./ui";

/**
 * « Pour quelle plateforme ? »: one tap sets the export's size, sound level and the zones to keep free, and the
 * picture format of the montage. A length over the platform's usual limit is a warning, never a block. « Image de
 * couverture » saves the frame under the playhead as a JPEG, at the export's size.
 */
export function StudioExportPreset({ story, editable, onChange, onCover }: {
  story: Story; editable: boolean; onChange: (story: Story) => void; onCover: (width: number, height: number) => Promise<void>;
}) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const spec = story.platform ? platformSpecs[story.platform] : null;
  const total = duration(story);
  const pick = (platform: StudioPlatform | undefined) => {
    const { platform: _old, ...rest } = story;
    onChange(platform ? { ...rest, platform, aspect: platformSpecs[platform].aspect } : rest);
  };
  const size = spec ? [spec.width, spec.height] : story.aspect === "wide" ? [1920, 1080] : story.aspect === "square" ? [1080, 1080] : [1080, 1920];
  return <div className="studio-panel-group studio-feature">
    {editable && <StudioPresetPicker group="platform" label={tr("studio.platform.title")} value={story.platform} options={studioPlatforms}
      noneLabel={tr("studio.platform.none")} labelOf={id => tr(`studio.platform.${id}`)} onChange={pick} />}
    <StudioUnavailable id="export-free" />
    {spec && <p className="studio-picker-hint">{tr("studio.platform.summary", { width: spec.width, height: spec.height })}</p>}
    {spec?.maxSeconds && total > spec.maxSeconds && <p className="studio-picker-hint" role="status">
      {tr("studio.platform.tooLong", { minutes: Math.round(spec.maxSeconds / 60) })}</p>}
    <div className="studio-feature-row">
      <button type="button" className="btn btn-small" disabled={saving} onClick={async () => {
        setSaving(true); setError("");
        try { await onCover(size[0], size[1]); } catch { setError(tr("studio.platform.coverFailed")); } finally { setSaving(false); }
      }}>{tr("studio.platform.cover")}</button>
    </div>
    <ErrorNote>{error}</ErrorNote>
  </div>;
}
