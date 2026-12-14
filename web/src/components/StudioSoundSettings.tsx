import { t as tr } from "../i18n";
import { StudioUnavailable } from "./StudioUnavailable";
import { defaultStudioMix, type StudioMix } from "../../../server/src/studioproductionsettings";

export function StudioSoundSettings({ mix = defaultStudioMix, disabled, onChange }: {
  mix?: StudioMix; disabled: boolean; onChange: (mix: StudioMix) => void;
}) {
  const controls = [
    { key: "gainDb", text: tr("studio.audioMaster"), min: -24, max: 6, step: 1, unit: "dB" },
    { key: "fadeIn", text: tr("studio.audioFadeIn"), min: 0, max: 15, step: .1, unit: "s" },
    { key: "fadeOut", text: tr("studio.audioFadeOut"), min: 0, max: 15, step: .1, unit: "s" },
  ] as const;
  return <details className="studio-sound-settings">
    <summary>{tr("studio.audioMix")}</summary>
    <fieldset disabled={disabled}>
      <legend>{tr("studio.audioScope")}</legend>
      {controls.map(c => <label key={c.key}>
        <span>{c.text}</span>
        <input type="range" min={c.min} max={c.max} step={c.step} value={mix[c.key]}
          aria-valuetext={mix[c.key] + " " + c.unit}
          onChange={event => onChange({ ...mix, [c.key]: event.target.valueAsNumber })} />
        <output>{mix[c.key]} {c.unit}</output>
      </label>)}
      <StudioUnavailable id="mix-advanced" />
      <button type="button" className="btn btn-small" onClick={() => onChange(defaultStudioMix)}>
        {tr("studio.audioReset")}
      </button>
    </fieldset>
  </details>;
}
