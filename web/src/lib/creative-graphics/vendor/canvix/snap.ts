// Derived from Canvix src/lib/editor-utils.ts, MIT, Copyright (c) 2026 Ashiq Hussain Mir.
// Upstream commit 1b1eea8f4d0da6cbc09567e4ebad7904ae9a7a37. See LICENSE in this directory.
export interface GuideLine {
  axis: 'x' | 'y'
  position: number // page-space coordinate
}

export const SNAP_THRESHOLD = 6 // page units (pre-zoom)

export function computeSnap(
  moving: { x: number; y: number; width: number; height: number; rotation: number },
  others: { x: number; y: number; width: number; height: number; rotation: number }[],
  page: { width: number; height: number }
): { dx: number; dy: number; guides: GuideLine[] } {
  const guides: GuideLine[] = []
  let dx = 0
  let dy = 0

  const movingCx = moving.x + moving.width / 2
  const movingCy = moving.y + moving.height / 2

  const xTargets: number[] = [page.width / 2, 0, page.width]
  const yTargets: number[] = [page.height / 2, 0, page.height]
  for (const o of others) {
    xTargets.push(o.x + o.width / 2, o.x, o.x + o.width)
    yTargets.push(o.y + o.height / 2, o.y, o.y + o.height)
  }

  let bestX: { dist: number; pos: number } | null = null
  for (const target of xTargets) {
    for (const edge of [moving.x, movingCx, moving.x + moving.width]) {
      const d = target - edge
      if (Math.abs(d) <= SNAP_THRESHOLD && (bestX === null || Math.abs(d) < Math.abs(bestX.dist))) {
        bestX = { dist: d, pos: target }
      }
    }
  }
  let bestY: { dist: number; pos: number } | null = null
  for (const target of yTargets) {
    for (const edge of [moving.y, movingCy, moving.y + moving.height]) {
      const d = target - edge
      if (Math.abs(d) <= SNAP_THRESHOLD && (bestY === null || Math.abs(d) < Math.abs(bestY.dist))) {
        bestY = { dist: d, pos: target }
      }
    }
  }

  if (bestX) {
    dx = bestX.dist
    guides.push({ axis: 'x', position: bestX.pos })
  }
  if (bestY) {
    dy = bestY.dist
    guides.push({ axis: 'y', position: bestY.pos })
  }
  return { dx, dy, guides }
}
