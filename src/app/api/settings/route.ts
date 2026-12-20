import { connection } from "next/server";
import { handle, ok } from "@/lib/api";
import { getSettings, saveSettings } from "@/lib/store";

export async function GET() {
  await connection();
  return handle(() => ok(getSettings()));
}

export async function PUT(req: Request) {
  return handle(async () => {
    saveSettings(await req.json());
    return ok(getSettings());
  });
}
