import { connection } from "next/server";
import { handle, ok } from "@/lib/api";
import { createProject, listProjects } from "@/lib/store";

export async function GET() {
  await connection();
  return handle(() => ok(listProjects()));
}

export async function POST(req: Request) {
  return handle(async () => {
    const body = (await req.json()) as { key: string; name: string; description?: string };
    return ok(createProject(body), 201);
  });
}
