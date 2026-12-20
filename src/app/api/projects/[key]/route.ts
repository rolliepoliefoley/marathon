import { handle, ok, requireProject } from "@/lib/api";
import { deleteProject, getBundle, updateProject } from "@/lib/store";

export async function GET(_req: Request, ctx: RouteContext<"/api/projects/[key]">) {
  const { key } = await ctx.params;
  return handle(() => {
    const b = getBundle(key);
    if (!b) throw new Error(`Project ${key} not found`);
    return ok(b);
  });
}

export async function PATCH(req: Request, ctx: RouteContext<"/api/projects/[key]">) {
  const { key } = await ctx.params;
  return handle(async () => {
    requireProject(key);
    return ok(updateProject(key, await req.json()));
  });
}

export async function DELETE(_req: Request, ctx: RouteContext<"/api/projects/[key]">) {
  const { key } = await ctx.params;
  return handle(() => {
    deleteProject(key);
    return ok({ ok: true });
  });
}
