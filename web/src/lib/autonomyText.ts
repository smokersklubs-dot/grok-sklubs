import type { Autonomy, ComputerState } from "../types";

/**
 * What an autonomy level says it does. « Prudent » depends on the server: on its own Linux computer a bot's commands run
 * inside it and do not ask one by one; without one (SHELL_ENABLED), each command does ask. Until the server has said
 * which (`kind` undefined), the text that promises less is shown.
 */
export const autonomyTextKey = (level: Autonomy, kind: ComputerState["kind"] | undefined) =>
  level === "careful" && kind !== "browser" && kind !== "none" ? ("autonomy.careful.textLinux" as const) : (`autonomy.${level}.text` as const);
