import { handle, ok, requireProject } from "@/lib/api";
import { getProvider } from "@/lib/ai/provider";
import { suggestNextSprint } from "@/lib/ai/plan";
import { buildPlanningContext } from "@/lib/planning";
import { listIssues, listStatuses } from "@/lib/store";

/** Body: { capacity?: number }. Runs the AI planner (or the built-in one in demo mode). */
export async function POST(req: Request, ctx: RouteContext<"/api/projects/[key]/planning/suggest">) {
  const { key } = await ctx.params;
  return handle(async () => {
    const project = requireProject(key);
    const { capacity } = (await req.json().catch(() => ({}))) as { capacity?: number };
    const done = new Set(listStatuses(project.id).filter((s) => s.category === "done").map((s) => s.id));
    const issues = listIssues(project);
    const doneIds = new Set(issues.filter((i) => i.status_id != null && done.has(i.status_id)).map((i) => i.id));
    const plan = await suggestNextSprint(getProvider(), buildPlanningContext(project), issues, doneIds, capacity && capacity > 0 ? capacity : undefined);
    return ok(plan);
  });
}
