import { handle, ok, requireProject } from "@/lib/api";
import { buildProjection } from "@/lib/projection";

/** ?mode=builtin|ai&capacity=N */
export async function GET(req: Request, ctx: RouteContext<"/api/projects/[key]/projection">) {
  const { key } = await ctx.params;
  return handle(() => {
    const u = new URL(req.url);
    const capacity = Number(u.searchParams.get("capacity")) || undefined;
    const mode = u.searchParams.get("mode") === "ai" ? "ai" : "builtin";
    return ok(buildProjection(requireProject(key), { mode, capacity }));
  });
}
