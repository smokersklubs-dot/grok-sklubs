/**
 * Refonte, lot D — the Connaissances destination's wire types (server/src/knowledgeroutes.ts,
 * web/src/components/KnowledgeView.tsx, KnowledgeSource.tsx). Every value is read from the account's own records.
 */
import type { Capability } from "./clientshared/capabilities.js";

/**
 * memory: an agent's notes · archives: conversations and notes imported from other assistants (ChatGPT, dot…) ·
 * files: an agent's library · docs: a document base (an agent's or a project's « collection ») · team: shared team notes
 * (a workspace or a project) · teamFolder: the folder shared by the team's computers.
 */
export type KnowledgeKind = "memory" | "archives" | "files" | "docs" | "team" | "teamFolder";

export interface KnowledgeSource {
  /** Stable id of the source's page (`?view=knowledge&source=<id>`): `memory-<bot>`, `archives-<bot>`, `team-workspace-<id>`… */
  id: string;
  kind: KnowledgeKind;
  /** The agent, the project or the workspace's name; the screen words the kind. */
  name: string;
  botId: string | null;
  /** How many notes, archives, documents or entries (null: not counted for this kind). */
  count: number | null;
  updatedAt: number | null;
  /** Whether it can be read now (a team folder on a server without Linux computers is « non prise en charge »…). */
  capability: Capability;
  /** The agents that read it, and how (`always`, `onRequest`: only when asked, `off`: its tool family is off, `no`). */
  readers: { botId: string; name: string; reads: "always" | "onRequest" | "off" | "no" }[];
}

/** Where a fact came from: the message it was said in (open it with the resolver), an imported archive, a file. */
export interface Provenance {
  kind: "message" | "import" | "learned" | "unknown";
  /** `message:<bot>:<generation>:<seq>` for GET /api/resolve, when the message was found. */
  ref: string | null;
  at: number | null;
  quote: string;
}

/** One item of a source's page: a note, an archive, a file, a document, a team note. */
export interface KnowledgeItem {
  id: string;
  title: string;
  text: string;
  at: number | null;
  /** memory: chat, learned, import · archives: chatgpt, dot, other · files: file, dir · team: active, pending… */
  tag: string;
  /** files: the path to list or download. */
  path?: string;
  bytes?: number;
  provenance?: Provenance;
}

export interface KnowledgeSourcePage { source: KnowledgeSource; items: KnowledgeItem[]; total: number; offset: number; limit: number }

export interface KnowledgeHit { sourceId: string; kind: KnowledgeKind; sourceName: string; title: string; excerpt: string; at: number | null; provenance?: Provenance; path?: string }

export interface KnowledgeView { sources: KnowledgeSource[] }
