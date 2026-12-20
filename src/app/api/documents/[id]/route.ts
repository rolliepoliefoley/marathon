import { handle, ok } from "@/lib/api";
import { getDocument } from "@/lib/store";

/** The extracted text of an uploaded PRD/BRD. */
export async function GET(_req: Request, ctx: RouteContext<"/api/documents/[id]">) {
  const { id } = await ctx.params;
  return handle(() => {
    const doc = getDocument(Number(id));
    if (!doc) throw new Error("Document not found");
    return ok(doc);
  });
}
