/** A single attachment editor: either the shared media, or one real account's explicit override. */
import { useState } from "react";
import { useT } from "../../i18n";
import { Icon } from "../Icon";
import { SocialMediaPicker } from "./SocialMediaPicker";
import { addMedia } from "./mediaVariants";
import type { PostMedia } from "./socialApi";

export function SocialMediaEditor({ media, scope, disabled, remoteEnabled, onChange, onBusy }: {
  media: readonly PostMedia[];
  scope?: { handle: string; custom: boolean; max: number; onCustomize: () => void; onInherit: () => void };
  disabled: boolean; remoteEnabled: boolean;
  onChange: (edit: (previous: PostMedia[]) => PostMedia[]) => void;
  onBusy: (busy: boolean) => void;
}) {
  const t = useT();
  const [picker, setPicker] = useState(false);
  const inherited = !!scope && !scope.custom;
  const canEdit = !disabled && !inherited;
  const limit = scope?.max;
  const full = limit != null && media.length >= limit;
  const heading = scope ? t("social.media.accountHeading", {handle:scope.handle}) : t("social.composer.media");
  return <section className="sx-media" aria-label={heading}>
    <div className="sx-row"><strong>{heading}</strong>
      {scope && <span className="status-chip">{t(inherited ? "social.media.inherited" : "social.media.custom")}</span>}
      {canEdit && !full && <button type="button" className="btn btn-small" onClick={() => setPicker(true)}><Icon name="image" size={14}/>{t("social.composer.addMedia")}</button>}
    </div>
    {scope && <>
      <p className="muted small">{t(inherited ? "social.media.inheritedHint" : "social.media.customHint")}</p>
      <div className="sx-row">
        <button type="button" className="btn btn-small" disabled={disabled} onClick={() => {setPicker(false);if(inherited)scope.onCustomize();else scope.onInherit();}}>{t(inherited ? "social.media.customize" : "social.media.useCommon")}</button>
        <small className="muted">{t("social.media.accountLimit", {n:media.length,max:scope.max})}</small>
      </div>
      {scope.custom && !media.length && <p className="dest-note">{t("social.media.explicitEmpty")}</p>}
    </>}
    {media.map((m,i)=><div key={m.id+i} className="sx-media-row">
      {m.kind === "image" ? <img src={m.url} alt=""/> : <span className="sx-picker-video"><Icon name="film" size={18}/></span>}
      <label className="sx-field"><span>{t("social.composer.alt",{name:m.name})}</span>
        <input className="input" value={m.alt} maxLength={1500} readOnly={inherited} disabled={disabled} onChange={e=>{const alt=e.target.value;if(canEdit)onChange(old=>old.map((x,k)=>k===i?{...x,alt}:x));}}/></label>
      {!inherited && <button type="button" className="btn btn-small btn-ghost" disabled={disabled} onClick={()=>onChange(old=>old.filter((_,k)=>k!==i))} aria-label={t("social.composer.removeMedia",{name:m.name})}><Icon name="trash" size={14}/></button>}
    </div>)}
    {picker && canEdit && !full && <SocialMediaPicker remoteEnabled={remoteEnabled} onBusyChange={onBusy} onClose={()=>setPicker(false)} onPick={m=>{onChange(old=>addMedia(old,{id:m.id,alt:"",name:m.name,kind:m.kind,mime:m.mime,url:m.url,bytes:m.bytes,width:m.width,height:m.height,seconds:m.seconds}));setPicker(false);}}/>}
  </section>;
}
