/**
 * Named permission presets for a bot (inspired by DeepSeek Harness's permission presets,
 * integrated natively): a preset is a bundle of tool families switched off, applied on top of
 * the bot's own disabledTools. It changes which tools are offered in a turn — approvals and
 * autonomy keep working exactly as before. "" (no preset) is the standard behaviour.
 */
export const PERMISSION_PRESETS = {
  standard: { label: "Standard", disabledGroups: [] as string[] },
  lecture: { label: "Lecture seule", disabledGroups: ["shell", "computer", "apps", "video"] },
  bureau: { label: "Bureau (sans terminal)", disabledGroups: ["shell", "computer"] },
  discret: { label: "Discret (sans comptes externes)", disabledGroups: ["apps", "video", "images", "reach"] },
} as const;

export type PermissionPresetName = keyof typeof PERMISSION_PRESETS;
export const PERMISSION_PRESET_NAMES = Object.keys(PERMISSION_PRESETS) as PermissionPresetName[];

export const isPermissionPreset = (v: unknown): v is PermissionPresetName =>
  typeof v === "string" && Object.prototype.hasOwnProperty.call(PERMISSION_PRESETS, v);

/** The tool families a preset switches off; an unknown or empty preset switches off nothing. */
export function presetDisabledGroups(name: unknown): string[] {
  return isPermissionPreset(name) ? [...PERMISSION_PRESETS[name].disabledGroups] : [];
}

/** The bot's own switched-off families plus its preset's, deduplicated. */
export function effectiveDisabledGroups(bot: { disabledTools?: readonly string[]; permissionPreset?: string | null }): string[] {
  return [...new Set([...(bot.disabledTools ?? []), ...presetDisabledGroups(bot.permissionPreset)])];
}

/** One app-family permission, shared by tool discovery, execution and live revocation. */
export function appsAllowed(bot: { disabledTools: readonly string[]; character: {permissionPreset?: string} } | null | undefined): boolean {
  return !!bot && !effectiveDisabledGroups({disabledTools:bot.disabledTools, permissionPreset:bot.character.permissionPreset}).includes("apps");
}
