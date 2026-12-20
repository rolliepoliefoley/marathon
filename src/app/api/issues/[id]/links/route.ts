import { handle, ok } from "@/lib/api";
import { addLink, removeLink } from "@/lib/relations";

/** Body: { blockedBy?: number, blocks?: number } — adds one dependency relative to this issue. */
export async function POST(req: Request, ctx: RouteContext<"/api/issues/[id]/links">) {
  const id = Number((await ctx.params).id);
  return handle(async () => {
    const b = (await req.json()) as { blockedBy?: number; blocks?: number };
    if (b.blockedBy != null) addLink(Number(b.blockedBy), id);
    else if (b.blocks != null) addLink(id, Number(b.blocks));
    else throw new Error("Pass blockedBy or blocks");
    return ok({ ok: true });
  });
}

export async function DELETE(req: Request, ctx: RouteContext<"/api/issues/[id]/links">) {
  const id = Number((await ctx.params).id);
  return handle(() => {
    const u = new URL(req.url);
    const blockedBy = u.searchParams.get("blockedBy");
    const blocks = u.searchParams.get("blocks");
    if (blockedBy) removeLink(Number(blockedBy), id);
    if (blocks) removeLink(id, Number(blocks));
    return ok({ ok: true });
  });
}
