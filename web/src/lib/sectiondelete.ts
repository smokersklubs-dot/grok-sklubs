import type { t as translate } from "../i18n";

/** GET /sections/:id/contents: what a project holds, deleted for good with it (server/src/brand-scope.ts projectContents). */
export interface ProjectContents { brand: boolean; facts: boolean; journal: boolean; instructions: boolean }

const LABELS = { brand: "brand.title", facts: "facts.title", journal: "dj.title", instructions: "sections.instructions" } as const;

/** The question asked before a section is deleted: its bots stay, and what goes with it is named, only when there is some. */
export function sectionDeleteQuestion(t: typeof translate, intl: string, name: string, contents: ProjectContents): string {
  const list = (Object.keys(LABELS) as (keyof ProjectContents)[]).filter((k) => contents[k]).map((k) => t(LABELS[k]));
  const question = t("sections.deleteConfirm", { name });
  return list.length ? `${question} ${t("sections.deleteHolds", { list: new Intl.ListFormat(intl, { type: "conjunction" }).format(list) })}` : question;
}
