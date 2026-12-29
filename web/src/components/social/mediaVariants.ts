import type { PostMedia, Variant, VariantInput } from "./socialApi";
/** Absence inherits; an explicit empty array suppresses all common attachments for this account. */
export const effectiveMedia = (common: readonly PostMedia[], variant?: Variant): readonly PostMedia[] => variant?.media ?? common;
export const copyMedia = (media: readonly PostMedia[]): PostMedia[] => media.map(item => ({ ...item }));
export const mediaRefs = (media: readonly PostMedia[]) => media.map(({ id, alt }) => ({ id, alt }));
export function variantInput(variant: Variant): VariantInput {
  const { media, ...fields } = variant;
  return media === undefined ? fields : { ...fields, media: mediaRefs(media) };
}
export function addMedia(media: PostMedia[], item: PostMedia): PostMedia[] {
  // Reusing a library entry must not accidentally add it twice, or lose the existing ALT text.
  return media.some(m => m.id === item.id) ? media : [...media,item];
}
export function mediaForPayload(common: readonly PostMedia[], variant?: Variant) {
  return effectiveMedia(common, variant).map(m => ({ url:m.url, kind:m.kind, mime:m.mime, alt:m.alt, name:m.name,
    bytes:m.bytes ?? undefined, width:m.width ?? undefined, height:m.height ?? undefined, seconds:m.seconds ?? undefined }));
}
