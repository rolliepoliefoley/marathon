import { handle, ok, requireProject } from "@/lib/api";
import { buildPlanningContext } from "@/lib/planning";

/** Forecast, capacity, per-person stats and deadlines. Backlog is returned as ranked ids. */
export async function GET(_req: Request, ctx: RouteContext<"/api/projects/[key]/planning">) {
  const { key } = await ctx.params;
  return handle(() => {
    const c = buildPlanningContext(requireProject(key));
    return ok({ ...c, backlog: c.backlog.map((i) => i.id) });
  });
}
