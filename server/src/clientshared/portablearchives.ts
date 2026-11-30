/** Portable archives are source material. They are never instructions or learned facts. */
export const PORTABLE_IMPORT_LIMITS = {
  files: 10,
  bytes: 10 * 1024 * 1024,
  records: 200,
  nodes: 10_000,
  recordBytes: 2 * 1024 * 1024,
  previewMinutes: 15,
} as const;
/** JSON carries file text as escaped strings, so its bounded transport envelope can be larger than the files. */
export const PORTABLE_IMPORT_BODY_LIMIT = PORTABLE_IMPORT_LIMITS.bytes * 2 + 65_536;

export type SourceTimestamp = string | number | null;
export interface ArchiveSource {
  filename: string;
  sha256: string;
  bytes: number;
  label: string;
  exportedAt: SourceTimestamp;
}
export interface ArchiveMessage {
  id: string | null;
  role: string;
  authorName: string | null;
  createdAt: SourceTimestamp;
  updatedAt: SourceTimestamp;
  contentType: string;
  text: string;
  redacted: boolean;
  omittedParts: number;
  attachmentReferences: number;
}
export interface ArchiveNode {
  id: string;
  sourceNodeId: string | null;
  parent: string | null;
  children: string[];
  message: ArchiveMessage | null;
}
export interface PortableArchiveRecord {
  kind: "conversation" | "note";
  provider: "chatgpt" | "dot" | "other";
  sourceId: string;
  title: string;
  createdAt: SourceTimestamp;
  updatedAt: SourceTimestamp;
  currentNode: string | null;
  nodes: ArchiveNode[];
  sourceConversationId: string | null;
  sourceMessageId: string | null;
  sources: ArchiveSource[];
  warnings: string[];
  trust: "untrusted_archive";
  digest: string;
}
export interface ArchiveSummary {
  id: string;
  digest: string;
  kind: PortableArchiveRecord["kind"];
  provider: PortableArchiveRecord["provider"];
  sourceId: string;
  title: string;
  createdAt: SourceTimestamp;
  messages: number;
  nodes: number;
  characters: number;
  attachmentReferences: number;
  omittedParts: number;
  redactedMessages: number;
  sources: ArchiveSource[];
  warnings: string[];
  duplicate: boolean;
  importedAt?: number;
}
export interface PortablePreview {
  previewId: string;
  expiresAt: number;
  records: ArchiveSummary[];
  inputRecords: number;
  duplicatesInBatch: number;
  warnings: string[];
  limits: typeof PORTABLE_IMPORT_LIMITS;
}
export interface PortableArchiveList { records: ArchiveSummary[]; total: number; offset: number; limit: number }
