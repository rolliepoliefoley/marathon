import "server-only";
import { db } from "./db";
import { getProject } from "./store";
import type { Project } from "./types";

export function getProjectById(id: number): Project {
  const r = db().prepare("SELECT key FROM projects WHERE id = ?").get(id) as { key: string } | undefined;
  const p = r ? getProject(r.key) : null;
  if (!p) throw new Error("Project not found");
  return p;
}
