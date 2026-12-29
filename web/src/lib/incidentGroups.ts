/**
 * Consecutive identical incidents, shown once with their total — audit visuel réel 29/12/2026 : the bot's
 * « Incidents » panel listed the same line five times (« C'était trop long » ×5), which reads as noise and
 * hides the one incident that differs. The server already counts recurrences of one failure (FailureView.count) ;
 * this only folds rows that sit next to each other with the same class, tool and status, summing their counts.
 * Order is untouched (the list stays chronological) and nothing is dropped : the total is the sum of the counts.
 */
export interface IncidentLike {
  cls: string;
  tool?: string;
  status: string;
  count: number;
}

export interface IncidentGroup<T extends IncidentLike> {
  row: T;
  /** How many incidents this line stands for (the summed server counts of the folded rows). */
  total: number;
}

export function groupIncidents<T extends IncidentLike>(rows: readonly T[]): IncidentGroup<T>[] {
  const out: IncidentGroup<T>[] = [];
  for (const row of rows) {
    const last = out[out.length - 1];
    if (last && last.row.cls === row.cls && last.row.tool === row.tool && last.row.status === row.status) {
      last.total += row.count;
    } else {
      out.push({ row, total: row.count });
    }
  }
  return out;
}
