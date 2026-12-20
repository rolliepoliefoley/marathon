import { handle, ok, requireProject } from "@/lib/api";
import { createStatus, reorderStatuses } from "@/lib/store";

export async function POST(req: Request, ctx: RouteContext<"/api/projects/[key]/statuses">) {
  const { key } = await ctx.params;
  return handle(async () => ok(createStatus(requireProject(key).id, await req.json()), 201));
}

/** Body: { order: number[] } */
export async function PUT(req: Request, ctx: RouteContext<"/api/projects/[key]/statuses">) {
  const { key } = await ctx.params;
  return handle(async () => {
    const { order } = (await req.json()) as { order: number[] };
    reorderStatuses(requireProject(key).id, order);
    return ok({ ok: true });
  });
}
