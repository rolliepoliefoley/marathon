import { handle, ok, requireProject } from "@/lib/api";
import { extractText } from "@/lib/docparse";
import { startImport } from "@/lib/jobs";
import { listJobs } from "@/lib/store";

export async function GET(_req: Request, ctx: RouteContext<"/api/projects/[key]/import">) {
  const { key } = await ctx.params;
  return handle(() => ok(listJobs(requireProject(key).id)));
}

/** multipart/form-data with "file", or "text" (+ optional "filename"). */
export async function POST(req: Request, ctx: RouteContext<"/api/projects/[key]/import">) {
  const { key } = await ctx.params;
  return handle(async () => {
    const project = requireProject(key);
    const form = await req.formData();
    const file = form.get("file");
    let filename = String(form.get("filename") || "pasted.md");
    let text = String(form.get("text") || "");
    if (file && typeof file !== "string") {
      filename = file.name;
      text = await extractText(file.name, Buffer.from(await file.arrayBuffer()));
    }
    if (text.trim().length < 40) throw new Error("The document is empty or too short to break down.");
    return ok({ jobId: startImport(project, filename, text) }, 202);
  });
}
