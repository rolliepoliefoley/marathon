import type { Issue } from "./types";

/** Header text for a backlog epic group, e.g. "5 in backlog · 13 pts · 2 unestimated". */
export function backlogGroupSummary(rows: Pick<Issue, "story_points">[]): string {
  const pts = rows.reduce((a, i) => a + (i.story_points ?? 0), 0);
  const unestimated = rows.filter((i) => i.story_points == null).length;
  return `${rows.length} in backlog · ${pts} pts${unestimated > 0 ? ` · ${unestimated} unestimated` : ""}`;
}
