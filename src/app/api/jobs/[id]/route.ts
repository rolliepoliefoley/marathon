import { handle, ok } from "@/lib/api";
import { getJob } from "@/lib/store";

export async function GET(_req: Request, ctx: RouteContext<"/api/jobs/[id]">) {
  const { id } = await ctx.params;
  return handle(() => {
    const j = getJob(id);
    if (!j) throw new Error("Job not found");
    return ok(j);
  });
}
