import type { CSSProperties, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { useT } from "../i18n";
import "./OwnerOverview.css";
type KpiTone="violet"|"warn"|"ok"|"neutral"|"danger";
/** Indicator row of the Pixel Close mockups. `pill` is the state chip beside the value (Accueil, Applications);
 *  `labelTone` draws the label itself as a chip (Agents); `labelFirst` puts the label above the value (Applications). */
export function OwnerKpis({items,labelFirst=false}:{labelFirst?:boolean;items:{icon:IconName;label:string;value:ReactNode;tone?:"violet"|"warn"|"ok"|"neutral";labelTone?:KpiTone;pill?:{text:string;tone:KpiTone;icon?:IconName};onClick?:()=>void}[]}){
 return <div className={"owner-kpis"+(labelFirst?" is-label-first":"")} style={{"--owner-kpi-count":items.length} as CSSProperties}>{items.map((item,i)=>{const body=<><span className={"owner-kpi-icon tone-"+(item.tone??"violet")}><Icon name={item.icon} size={23}/></span><span className="owner-kpi-text"><span className={"owner-kpi-label"+(item.labelTone?" owner-kpi-pill tone-"+item.labelTone:"")}>{item.label}</span><span className="owner-kpi-value"><strong>{item.value??"—"}</strong>{item.pill&&<span className={"owner-kpi-pill tone-"+item.pill.tone}>{item.pill.icon&&<Icon name={item.pill.icon} size={12}/>}{item.pill.text}</span>}</span></span></>;return item.onClick?<button key={i} type="button" className="owner-kpi" onClick={item.onClick}>{body}</button>:<div key={i} className="owner-kpi">{body}</div>;})}</div>;
}
export function OwnerPanel({title,icon,children,action,className=""}:{title:string;icon:IconName;children:ReactNode;action?:ReactNode;className?:string}){
 return <section className={"home-section owner-panel "+className}><header className="home-section-head"><h2><Icon name={icon} size={19}/>{title}</h2>{action}</header>{children}</section>;
}
export function OwnerEmpty({unknown=false}:{unknown?:boolean}){const t=useT();return <p className="muted small">{unknown?t("ownerUI.unknown"):"—"}</p>;}
