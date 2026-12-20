import { handle, ok, requireProject } from "@/lib/api";
import { getProvider } from "@/lib/ai/provider";
import { sequenceWithAI } from "@/lib/ai/sequence";
import { buildProjection } from "@/lib/projection";

/** Body: { capacity?: number }. Asks the AI to sequence the backlog, saves it, and returns the AI projection. */
export async function POST(req: Request, ctx: RouteContext<"/api/projects/[key]/projection/ai">) {
  const { key } = await ctx.params;
  return handle(async () => {
    const project = requireProject(key);
    const provider = getProvider();
    if (!provider) throw new Error("AI projection needs Claude or OpenAI: switch the provider in AI settings (demo mode uses the built-in projection)");
    const { capacity } = (await req.json().catch(() => ({}))) as { capacity?: number };
    await sequenceWithAI(provider, project, capacity && capacity > 0 ? capacity : undefined);
    return ok(buildProjection(project, { mode: "ai", capacity }));
  });
}
