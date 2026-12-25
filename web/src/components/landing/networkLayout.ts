/**
 * The layout of the landing page's team network (« Ils se parlent. Tu regardes. », Network.tsx), pure and
 * deterministic so it can be tested in node: where the companions and the AI-model hubs sit in the stage, how big each
 * one is, which pairs are linked by a curved line, and how far each node is from the team lead (the order in which a
 * mission cascades). Node 0 is the team lead, in the middle; the model hubs are spread out by farthest-point picking;
 * every node is reachable from the lead.
 */

export interface NetLink { a: number; b: number; bend: number }
export interface NetLayout {
  /** The base size (CSS px) a node is scaled from. */
  unit: number;
  /** Centre of each node, in the stage's CSS pixels. */
  points: { x: number; y: number }[];
  /** Each node's width and height. */
  sizes: number[];
  /** Indices of the model hubs. */
  models: number[];
  links: NetLink[];
  /** Neighbours of each node. */
  adj: number[][];
  /** For each companion, the nearest model hub (its « brain »); -1 for the hubs themselves. */
  brain: number[];
  /** Whether a node is too close to the top for a bubble above it (its bubble goes below). */
  low: boolean[];
}

/** A small deterministic random source: the same stage always looks the same. */
export function rng(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** How many companions and model hubs fit a stage of this width. */
export function countsFor(width: number): { bots: number; models: number } {
  return width < 620 ? { bots: 20, models: 5 } : width < 760 ? { bots: 28, models: 8 } : { bots: 40, models: 8 };
}

/** Steps from node `from` to every node along the links (Infinity when unreachable). */
export function levels(adj: number[][], from = 0): number[] {
  const out = adj.map(() => Infinity);
  out[from] = 0;
  const queue = [from];
  while (queue.length) {
    const i = queue.shift()!;
    for (const j of adj[i]) if (out[j] === Infinity) { out[j] = out[i] + 1; queue.push(j); }
  }
  return out;
}

/** The point on a link's curve at `u` (0 = node a, 1 = node b), and the curve's control point. */
export function curvePoint(A: { x: number; y: number }, B: { x: number; y: number }, bend: number, u: number): { x: number; y: number; qx: number; qy: number } {
  const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, dx = B.x - A.x, dy = B.y - A.y;
  const qx = mx - dy * bend, qy = my + dx * bend;
  return { x: (1 - u) * (1 - u) * A.x + 2 * (1 - u) * u * qx + u * u * B.x, y: (1 - u) * (1 - u) * A.y + 2 * (1 - u) * u * qy + u * u * B.y, qx, qy };
}

export function layoutNetwork(W: number, H: number, seed = 11): NetLayout {
  const rnd = rng(seed);
  const { bots, models: M } = countsFor(W);
  const T = bots + M;
  const phone = W < 620;
  const unit = Math.max(48, Math.min(phone ? 70 : 86, Math.sqrt((W * H) / T) * 0.52));
  const px = unit * 0.6, pt = unit * 0.95, pb = unit * 0.85;
  // Best-candidate sampling, then a few rounds of gentle repulsion.
  const pts = [{ x: W / 2, y: pt + (H - pt - pb) / 2 }];
  while (pts.length < T) {
    let best = pts[0], bd = -1;
    for (let k = 0; k < 40; k++) {
      const c = { x: px + rnd() * (W - 2 * px), y: pt + rnd() * (H - pt - pb) };
      let d = Infinity;
      for (const p of pts) d = Math.min(d, Math.hypot(p.x - c.x, p.y - c.y));
      if (d > bd) { bd = d; best = c; }
    }
    pts.push(best);
  }
  const d0 = Math.sqrt((W * H) / T) * 0.95;
  for (let it = 0; it < 70; it++) {
    for (let i = 1; i < T; i++) {
      const a = pts[i];
      for (let j = 0; j < T; j++) {
        if (i === j) continue;
        const b = pts[j], dx = a.x - b.x, dy = a.y - b.y, d = Math.hypot(dx, dy) || 1;
        if (d < d0) { const f = ((d0 - d) / d) * 0.06; a.x += dx * f; a.y += dy * f; }
      }
      a.x = Math.max(px, Math.min(W - px, a.x));
      a.y = Math.max(pt, Math.min(H - pb, a.y));
    }
  }
  // The model hubs: spread out, away from the lead.
  const models: number[] = [];
  const spread = (i: number) => Math.min(Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y) * 0.8, ...models.map((j) => Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y)));
  while (models.length < M) {
    let bi = -1, bv = -1;
    for (let i = 1; i < T; i++) { if (models.includes(i)) continue; const v = spread(i); if (v > bv) { bv = v; bi = i; } }
    models.push(bi);
  }
  const sizes = pts.map((_, i) => (i === 0 ? unit * 1.35 : models.includes(i) ? unit * 0.95 : unit * (0.86 + rnd() * 0.22)));
  // Links: each node to its nearest few, then every stray group tied to the rest.
  const adj: number[][] = pts.map(() => []);
  const links: NetLink[] = [];
  const tie = (i: number, j: number) => {
    if (i === j || adj[i].includes(j)) return;
    adj[i].push(j); adj[j].push(i);
    links.push({ a: Math.min(i, j), b: Math.max(i, j), bend: (rnd() - 0.5) * 0.3 });
  };
  const dist = (i: number, j: number) => Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
  pts.forEach((_, i) => {
    const near = pts.map((__, j) => j).filter((j) => j !== i).sort((p, q) => dist(i, p) - dist(i, q));
    for (const j of near.slice(0, i === 0 ? 7 : models.includes(i) ? 4 : 3)) tie(i, j);
  });
  for (;;) {
    const lv = levels(adj);
    const away = lv.map((d, i) => (d === Infinity ? i : -1)).filter((i) => i >= 0);
    if (!away.length) break;
    let best: [number, number] = [away[0], 0], bd = Infinity;
    for (const i of away) for (let j = 0; j < T; j++) if (lv[j] !== Infinity && dist(i, j) < bd) { bd = dist(i, j); best = [i, j]; }
    tie(best[0], best[1]);
  }
  const brain = pts.map((p, i) => {
    if (models.includes(i)) return -1;
    let best = models[0], bd = Infinity;
    for (const m of models) { const d = Math.hypot(pts[m].x - p.x, pts[m].y - p.y); if (d < bd) { bd = d; best = m; } }
    return best;
  });
  return { unit, points: pts, sizes, models, links, adj, brain, low: pts.map((p) => p.y < pt + unit * 0.35) };
}
