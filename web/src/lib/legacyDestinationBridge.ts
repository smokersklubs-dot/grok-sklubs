/** FIN03 retains its canonical active native routes until each historical screen has been qualified. */
import type { View } from "./destinations";
import type { NativeView } from "./nativeDestinations";

export function nativeForHistorical(view: View): NativeView {
  switch (view) {
    case "missions": return "tasks";
    case "creations": return "docs";
    case "agents": return "command";
    case "workflows": return "workflow";
    default: return view;
  }
}
export function historicalForNative(view: NativeView): View | null {
  switch (view) {
    case "workflow": return "workflows";
    case "command": return "agents";
    case "design":
    case "developer": return null;
    default: return view;
  }
}
