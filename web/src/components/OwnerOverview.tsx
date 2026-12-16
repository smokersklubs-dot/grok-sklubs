import type { CSSProperties, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { useT } from "../i18n";
import "./OwnerOverview.css";
import { kpiTrend, sparkPoints, useKpiHistory, type KpiPage } from "../lib/kpiHistory";
type KpiTone="violet"|"warn"|"ok"|"neutral"|"danger";
/** Indicator row of the Pixel Close mockups. `pill` is the state chip beside the value (Accueil, Applications);
 *  `labelTone` draws the label itself as a chip (Agents); `labelFirst` puts the label above the value (Applications).
 *  With `page`, each item with a number (`value`, or `hvalue` when the value is text like « 4 / 5 ») is recorded in the daily history and shows its
 *  7-day curve and its change since the previous recorded day (lib/kpiHistory.ts) — only from real recorded days. */
type KpiItem={icon:IconName;label:string;value:ReactNode;tone?:"violet"|"warn"|"ok"|"neutral";labelTone?:KpiTone;pill?:{text:string;tone:KpiTone;icon?:IconName};onClick?:()=>void;hkey?:string;hvalue?:number|null};
export function OwnerKpis({items,labelFirst=false,page,curves=true,trends=true}:{labelFirst?:boolean;page?:KpiPage;curves?:boolean;trends?:boolean;items:KpiItem[]}){
 const keyOf=(item:KpiItem,i:number)=>item.hkey??"k"+i;
 const series=useKpiHistory(page??"home",page?Object.fromEntries(items.map((item,i)=>[keyOf(item,i),item.hvalue??(typeof item.value==="number"?item.value:null)])):{});
 return <div className={"owner-kpis"+(labelFirst?" is-label-first":"")} style={{"--owner-kpi-count":items.length} as CSSProperties}>{items.map((item,i)=>{const points=page?series[keyOf(item,i)]:undefined;const trend=item.pill||!trends?null:kpiTrend(points);const spark=curves?sparkPoints(points):null;const body=<><span className={"owner-kpi-icon tone-"+(item.tone??"violet")}><Icon name={item.icon} size={23}/></span><span className="owner-kpi-text"><span className={"owner-kpi-label"+(item.labelTone?" owner-kpi-pill tone-"+item.labelTone:"")}>{item.label}</span><span className="owner-kpi-value"><strong>{item.value??"—"}</strong>{item.pill&&<span className={"owner-kpi-pill tone-"+item.pill.tone}>{item.pill.icon&&<Icon name={item.pill.icon} size={12}/>}{item.pill.text}</span>}{trend!==null&&trend!==0&&<KpiTrendPill n={trend}/>}</span></span>{spark&&<KpiSpark points={spark} tone={item.tone??"violet"}/>}</>;return item.onClick?<button key={i} type="button" className="owner-kpi" onClick={item.onClick}>{body}</button>:<div key={i} className="owner-kpi">{body}</div>;})}</div>;
}
/** « +1 » / « −2 » since the previous recorded day. */
export function KpiTrendPill({n}:{n:number}){const t=useT();return <span className={"owner-kpi-pill "+(n>0?"tone-ok":"tone-neutral")} title={t("ownerUI.trendHelp")}><Icon name={n>0?"arrowUp":"arrowDown"} size={12}/>{(n>0?"+":"−")+Math.abs(n)}</span>;}
/** The 7-day curve (decorative: the value and its trend are given in words). */
export function KpiSpark({points,tone}:{points:string;tone:string}){return <svg className={"owner-kpi-spark tone-"+tone} width="64" height="22" viewBox="0 0 64 22" aria-hidden="true" focusable="false"><polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>;}
export function OwnerPanel({title,icon,children,action,className=""}:{title:string;icon:IconName;children:ReactNode;action?:ReactNode;className?:string}){
 return <section className={"home-section owner-panel "+className}><header className="home-section-head"><h2><Icon name={icon} size={19}/>{title}</h2>{action}</header>{children}</section>;
}
export function OwnerEmpty({unknown=false}:{unknown?:boolean}){const t=useT();return <p className="muted small">{unknown?t("ownerUI.unknown"):"—"}</p>;}
