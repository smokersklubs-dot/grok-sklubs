/** Measure the current window, including split view on tablets and foldables.
 * Native lists still own their regular internal spacing and vertical insets. */
export function readingInsets(width: number, safe: { left: number; right: number }, maxWidth: number) {
  const edge = Math.max(0, (width - safe.left - safe.right - maxWidth) / 2);
  return { paddingLeft: safe.left + edge, paddingRight: safe.right + edge };
}
