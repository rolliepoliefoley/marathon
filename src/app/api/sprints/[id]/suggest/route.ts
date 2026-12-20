import { handle, ok } from "@/lib/api";
import { getSprint, getVelocity, suggestScope } from "@/lib/sprints";
import { getProjectById } from "@/lib/lookup";
import { listIssues, listStatuses, updateIssue } from "@/lib/store";

/**
 * Body: { capacity?: number, apply?: boolean }. Capacity defaults to the team's velocity.
 * Returns the suggested issue ids; with apply, also moves them into the sprint.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/sprints/[id]/suggest">) {
  const { id } = await ctx.params;
  return handle(async () => {
    const sprint = getSprint(Number(id));
    if (!sprint || sprint.state === "closed") throw new Error("Pick an open sprint");
    const project = getProjectById(sprint.project_id);
    const body = (await req.json().catch(() => ({}))) as { capacity?: number; apply?: boolean };
    const velocity = getVelocity(project.id).average;
    const capacity = body.capacity ?? velocity;
    if (capacity == null) throw new Error("No velocity yet: complete a sprint first, or enter a capacity");
    const done = new Set(listStatuses(project.id).filter((s) => s.category === "done").map((s) => s.id));
    const ids = suggestScope(sprint, listIssues(project), done, capacity);
    if (body.apply) for (const i of ids) updateIssue(i, { sprint_id: sprint.id });
    return ok({ ids, capacity, velocity });
  });
}
