/** Spec 09, V1-073: a team template its author published with a link (server/src/templatepublish.ts), as its author sees it. */
export type PublishScope = "team" | "public";
export interface PublishedTemplate {
  id: string; scope: PublishScope; workspaceId: string | null; workspace: string | null; title: string; bots: number; createdAt: number;
  /** "/?template=pub-…": opens the template's preview in the app (after sign-in). */
  path: string;
  /** The full link when the server knows its public address (PUBLIC_URL); otherwise the app adds its own address. */
  url: string | null;
}
export interface PublishedList {
  items: PublishedTemplate[]; max: number;
  /** « Public (avec le lien) » is offered (the server's owner can turn it off: TEMPLATE_PUBLIC_LINKS=off). */
  publicLinks: boolean;
  /** « Mon équipe » is in the account's plan (hosted mode: the plan's « bots partagés » switch). */
  teamPlan: boolean;
}
export const PUBLISHED_ID = /^pub-[A-Za-z0-9_-]{20,40}$/;
