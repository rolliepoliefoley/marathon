import "server-only";
import { getProject } from "./store";
import type { Project } from "./types";

export const ok = (data: unknown, status = 200) => Response.json(data, { status });
export const fail = (message: string, status = 400) => Response.json({ error: message }, { status });

/** Wrap a handler so thrown errors become JSON 400/500 responses. */
export async function handle(fn: () => Promise<Response> | Response): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[api]", msg);
    return fail(msg, /not found/i.test(msg) ? 404 : 400);
  }
}

export function requireProject(key: string): Project {
  const p = getProject(key);
  if (!p) throw new Error(`Project ${key} not found`);
  return p;
}
