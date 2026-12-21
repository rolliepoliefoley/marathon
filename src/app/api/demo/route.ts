import { handle, ok } from "@/lib/api";
import { seedDemo } from "@/lib/demo/seed";

/** Create, or reset, the DEMO sample project. */
export async function POST() {
  return handle(async () => {
    const p = await seedDemo();
    return ok({ key: p.key });
  });
}
