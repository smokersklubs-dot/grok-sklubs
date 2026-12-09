/**
 * Workflow Studio icons: the Higgsfield 3D pastel icons (web/public/xfield/icons, static files, no runtime API call) for
 * node categories, templates and empty states; the app's line icons stay for small controls.
 */
import type { WorkflowCategory } from "../../../../server/src/clientshared/workflownodes.ts";

export const CATEGORY_ICON: Record<WorkflowCategory, string> = {
  trigger: "trigger", logic: "condition", agent: "missions", data: "developer", app: "apps", human: "approval", social: "social", design: "design", report: "report",
};

/** A 3D icon by name (decorative: the text next to it says what it is). */
export function Icon3D({ name, size = 40, className = "" }: { name: string; size?: number; className?: string }) {
  return (
    <img className={`wf-3d ${className}`} src={`/xfield/icons/${name}-96.webp`} srcSet={`/xfield/icons/${name}-96.webp 96w, /xfield/icons/${name}-192.webp 192w`}
      sizes={`${size}px`} width={size} height={size} alt="" draggable={false} decoding="async" loading="lazy" />
  );
}
