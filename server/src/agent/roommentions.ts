import type { BotRecord } from "../store.js";

/**
 * OPENMAUSBOT sweep « Groupes — @nom porté par deux membres : refuser plutôt que deviner » (our own code). Two members of
 * a group whose names only differ by case or accents would both answer an @name: such a name is never guessed. A group
 * cannot be made (or changed) with two members of the same name, and for a group that already has them, the ambiguous
 * @name wakes nobody and the group is told to rename one (agent/team.ts).
 */
export const foldName = (name: string) => name.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** The first name carried by two of these bots (as the first of them writes it), or null. */
export function duplicateName(members: Pick<BotRecord, "name">[]): string | null {
  const seen = new Set<string>();
  for (const m of members) { const k = foldName(m.name); if (seen.has(k)) return members.find((x) => foldName(x.name) === k)!.name; seen.add(k); }
  return null;
}

/** Who a message names with "@": `targets` (each named member once), `ambiguous` (names two members share: nobody). */
export function mentionsIn<T extends Pick<BotRecord, "name">>(text: string, members: T[]): { targets: T[]; ambiguous: string[] } {
  if (/@(everyone|all|tous)\b/i.test(text)) return { targets: members, ambiguous: [] };
  const said = foldName(text);
  const named = members.filter((m) => said.includes("@" + foldName(m.name)));
  const ambiguous: string[] = [];
  const targets = named.filter((m) => {
    const same = members.filter((x) => foldName(x.name) === foldName(m.name));
    if (same.length < 2) return true;
    if (!ambiguous.some((a) => foldName(a) === foldName(m.name))) ambiguous.push(same[0].name);
    return false;
  });
  return { targets, ambiguous };
}
