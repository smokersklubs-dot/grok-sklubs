export const COLLECTION: readonly { readonly id: string; readonly name: string; readonly profile: Readonly<Record<string,unknown>> }[];
export function collectionProfile(id: string): Record<string,unknown>;
export function collectionProfileJson(id: string): string;
