/** « Sklubot au travail »: the made-up team of the landing page's demo (WorkDemo.tsx), drawn with our own characters. */
import type { Key } from "../../i18n";
import type { CharacterState } from "../../lib/botState";
import type { Character as CharacterLook } from "../../types";
import { DEFAULT_CHARACTER } from "../../types";
import { Character } from "../Character";

export interface Look { name: string; role: Key; shape: string; color: string; character: Partial<CharacterLook> }
const look = (name: string, role: Key, shape: string, color: string, character: Partial<CharacterLook>): Look =>
  ({ name, role, shape, color, character: { ...DEFAULT_CHARACTER, followCursor: false, euphoria: false, shout: false, cheeks: false, ...character } });
/**
 * « Compagnons » of the official collection (server/src/companions.ts), in their own colours (Character.tsx draws the
 * picture as is); only the window around them follows the interface's palette (« La DA des compagnons »). Lina is the constellation's lead too (constellationDemo.ts).
 */
const companion = (id: string): Partial<CharacterLook> => ({ type: "companion", companion: id });
export const LEAD = look("Lina", "ln.work.role.lead", "mochi", "sky", companion("galet-bleu-ciel"));
export const ATLAS = look("Atlas", "ln.work.role.research", "squircle", "teal", companion("cube-menthe"));
export const NOVA = look("Nova", "ln.work.role.sales", "egg", "plum", companion("etoile-jaune"));
export const BASILE = look("Basile", "ln.work.role.support", "pebble", "amber", companion("champignon-lilas"));
export const IRIS = look("Iris", "ln.work.role.writing", "cloud", "rose", companion("coeur-corail"));

export function Face({ b, size, state = "idle" }: { b: Look; size: number; state?: CharacterState }) {
  return <Character bot={{ shape: b.shape, color: b.color, name: b.name, character: b.character }} size={size} state={state} label={null} />;
}
export const Dots = () => <span className="wd-dots"><i /><i /><i /></span>;
