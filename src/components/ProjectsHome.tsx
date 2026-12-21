"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { Project } from "@/lib/types";
import { Button, Empty } from "./ui";

type Row = Project & { issueCount: number; openCount: number };

export function ProjectsHome() {
  const router = useRouter();
  const [projects, setProjects] = useState<Row[] | null>(null);
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [keyTouched, setKeyTouched] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const hasDemo = projects?.some((p) => p.key === "DEMO") ?? false;

  const loadDemo = async () => {
    if (hasDemo && !confirm("Reset the Demo project? Any changes you made to it will be replaced with the original sample data.")) return;
    setSeeding(true);
    setErr(null);
    try {
      const { key } = await api<{ key: string }>("/api/demo", { method: "POST" });
      router.push(`/p/${key}/board`);
    } catch (e) {
      setErr((e as Error).message);
      setSeeding(false);
    }
  };

  useEffect(() => {
    void api<Row[]>("/api/projects").then(setProjects);
  }, []);

  const suggestedKey = name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 5) || name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      const p = await api<Project>("/api/projects", { method: "POST", json: { name, key: keyTouched ? key : suggestedKey } });
      router.push(`/p/${p.key}/backlog`);
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-8">
      <h1 className="text-xl font-semibold tracking-tight">Projects</h1>
      <p className="mt-1 text-slate-500">Plan work on boards and timelines, and turn PRDs into estimated backlogs grounded in your codebase.</p>

      <form onSubmit={create} className="card mt-6 flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-64 flex-1">
          <label className="label">New project name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Checkout Revamp" />
        </div>
        <div className="w-32">
          <label className="label">Key</label>
          <input
            className="input uppercase"
            value={keyTouched ? key : suggestedKey}
            onChange={(e) => {
              setKeyTouched(true);
              setKey(e.target.value.toUpperCase());
            }}
            maxLength={10}
          />
        </div>
        <Button variant="primary" type="submit" disabled={!name.trim()}>
          Create project
        </Button>
        {err && <div className="w-full text-red-600">{err}</div>}
      </form>

      <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-slate-600">
        <Button variant={hasDemo ? "ghost" : "secondary"} disabled={seeding || projects === null} onClick={loadDemo}>
          {seeding ? "Loading demo…" : hasDemo ? "Reset demo project" : "Load demo project"}
        </Button>
        <span>
          A sample project (Trailhead, a trip-planning app) with a mock team, codebase, 4 finished sprints and PR history.
        </span>
      </div>

      <div className="mt-6">
        {projects === null ? (
          <div className="text-slate-500">Loading…</div>
        ) : projects.length === 0 ? (
          <Empty title="No projects yet">Create your first project above.</Empty>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {projects.map((p) => (
              <Link key={p.id} href={`/p/${p.key}/board`} className="card group flex items-center gap-4 p-4 transition hover:border-indigo-300 hover:shadow-sm">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-indigo-100 text-xs font-bold text-indigo-700">{p.key.slice(0, 3)}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium group-hover:text-indigo-700">{p.name}</div>
                  <div className="truncate text-xs text-slate-500">
                    {p.key} · {p.openCount} open / {p.issueCount} issues
                    {p.repo_owner ? ` · ${p.repo_owner}/${p.repo_name}` : ""}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
