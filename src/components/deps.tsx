"use client";
import type { Issue } from "@/lib/types";
import { useProject } from "./ProjectShell";

/** Open blockers (not done) for an issue. */
export function useOpenBlockers() {
  const { bundle, byId } = useProject();
  const done = new Set(bundle.statuses.filter((s) => s.category === "done").map((s) => s.id));
  return (issue: Issue) =>
    issue.blocked_by.map((id) => byId.get(id)).filter((b): b is Issue => !!b && !(b.status_id != null && done.has(b.status_id)));
}

export function BlockedBadge({ issue }: { issue: Issue }) {
  const blockers = useOpenBlockers()(issue);
  if (!blockers.length) return null;
  return (
    <span
      title={`Blocked by ${blockers.map((b) => `${b.key} ${b.title}`).join(", ")}`}
      className="shrink-0 rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-700"
    >
      ⛔ {blockers.map((b) => b.key).join(", ")}
    </span>
  );
}
