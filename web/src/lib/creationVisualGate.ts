/** Let only the owner edit a visual attached to the saved current creation. */
export function canOpenCreationVisual(s:{ owner:boolean; dirty:boolean; state:string; base:string|null; selected:string|null; latest:string|null }):boolean {
  return s.owner && !s.dirty && s.state === "saved" && !!s.base && s.base === s.selected && s.base === s.latest;
}
