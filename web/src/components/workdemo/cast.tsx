/** « Sklubot au travail »: the made-up team of the landing page's demo (WorkDemo.tsx), drawn with our own characters. */
import type { Key } from "../../i18n";
import type { CharacterState } from "../../lib/botState";
import type { Character as CharacterLook } from "../../types";
import { DEFAULT_CHARACTER } from "../../types";
import { Character } from "../Character";

export interface Look { name: string; role: Key; shape: string; color: string; character: Partial<CharacterLook> }
const look = (name: string, role: Key, shape: string, color: string, character: Partial<CharacterLook>): Look =>
  ({ name, role, shape, color, character: { ...DEFAULT_CHARACTER, followCursor: false, euphoria: false, shout: false, cheeks: false, ...character } });
/** The characters keep their own colours (Character.tsx); only the window around them is Palette H. */
export const LEAD = look("Lina", "ln.work.role.lead", "mochi", "sky", { eyes: "round", accessory: "headset", cheeks: true });
export const ATLAS = look("Atlas", "ln.work.role.research", "squircle", "teal", { eyes: "oval", accessory: "antenna" });
export const NOVA = look("Nova", "ln.work.role.sales", "egg", "plum", { eyes: "dot", accessory: "bow", cheeks: true });
export const BASILE = look("Basile", "ln.work.role.support", "pebble", "amber", { type: "dots" });
export const IRIS = look("Iris", "ln.work.role.writing", "cloud", "rose", { eyes: "wide", accessory: "sprout" });

export function Face({ b, size, state = "idle" }: { b: Look; size: number; state?: CharacterState }) {
  return <Character bot={{ shape: b.shape, color: b.color, name: b.name, character: b.character }} size={size} state={state} label={null} />;
}
export const Dots = () => <span className="wd-dots"><i /><i /><i /></span>;
