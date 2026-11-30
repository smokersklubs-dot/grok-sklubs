/**
 * MCP elicitation (mcpelicit.ts): the card in the chat, re-exported by shared.ts through its Card union (kept apart so
 * shared.ts does not grow). Spec: https://modelcontextprotocol.io/specification/2025-06-18/client/elicitation
 *  `app`: the connected app that asks (shown clearly, as the spec asks); `fields`: the flat form it wants;
 *  `sensitive`: a field looks like a password, a key or a card number — the spec says servers MUST NOT ask that, so
 *  only « Refuser » is offered; status: pending → accepted / declined / cancelled, or expired (no answer in time).
 */
export interface ElicitField { name: string; title: string; description?: string; kind: "string" | "number" | "integer" | "boolean" | "enum"; required: boolean; options?: { value: string; label: string }[]; format?: "email" | "uri" | "date" | "date-time"; min?: number; max?: number; minLength?: number; maxLength?: number; default?: string | number | boolean }
export interface ElicitCard { type: "elicit"; elicitId: string; app: string; message: string; fields: ElicitField[]; sensitive?: boolean; status: "pending" | "accepted" | "declined" | "cancelled" | "expired" }
