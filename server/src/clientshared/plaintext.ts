/**
 * Prod audit P4: a message's Markdown read as plain text, for one-line previews (sidebar, notifications, search):
 * « **Météo** » → « Météo », « [Test](https://…) » → « Test », no heading marks, list bullets, quotes or code fences.
 * Only for previews: the message itself is kept and shown as written. Only its beginning is read: the patterns below go
 * over a long run of spaces or marks again and again, and the server does nothing else meanwhile.
 */
const READ = 4000;
export function plainPreview(text: string): string {
  return text.trimStart().slice(0, READ)
    .replace(/```[^\n]*\n?/g, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\((?:[^()\s]|\([^)]*\))+\)/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+(?=\S)|\d+[.)]\s+(?=\S))/gm, "")
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2")
    .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?!\w)/g, "$1$2")
    .replace(/(^|[^\w_])_(?=\S)([^_\n]*?\S)_(?!\w)/g, "$1$2")
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/^\s*(?:[-*_]\s*){3,}$/gm, "")
    .replace(/[ \t]+\n/g, "\n");
}
