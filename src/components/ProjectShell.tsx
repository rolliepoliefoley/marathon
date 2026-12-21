"use client";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "@/lib/client";
import type { Issue, ProjectBundle } from "@/lib/types";
import { Button, cx } from "./ui";
import { IssueModal } from "./IssueModal";
import { CreateIssueDialog } from "./CreateIssueDialog";

interface Ctx {
  bundle: ProjectBundle;
  refresh: () => Promise<void>;
  openIssue: (id: number) => void;
  createIssue: (defaults?: Partial<Issue>) => void;
  patchIssue: (id: number, patch: Partial<Issue>) => Promise<void>;
  epics: Issue[];
  byId: Map<number, Issue>;
}

const ProjectCtx = createContext<Ctx | null>(null);
export function useProject(): Ctx {
  const c = useContext(ProjectCtx);
  if (!c) throw new Error("useProject outside ProjectShell");
  return c;
}

const NAV = [
  { href: "board", label: "Board", icon: "▦" },
  { href: "backlog", label: "Backlog", icon: "☰" },
  { href: "planning", label: "Sprint planning", icon: "◎" },
  { href: "projection", label: "Projection", icon: "◷" },
  { href: "timeline", label: "Timeline", icon: "▬" },
  { href: "dashboard", label: "Dashboard", icon: "◔" },
  { href: "import", label: "Import PRD", icon: "✦" },
  { href: "settings", label: "Project settings", icon: "⚙" },
];

export function ProjectShell({ children }: { children: ReactNode }) {
  const { key } = useParams<{ key: string }>();
  const pathname = usePathname();
  const [bundle, setBundle] = useState<ProjectBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [createDefaults, setCreateDefaults] = useState<Partial<Issue> | null>(null);

  const refresh = useCallback(async () => {
    try {
      setBundle(await api<ProjectBundle>(`/api/projects/${key}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [key]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const patchIssue = useCallback(
    async (id: number, patch: Partial<Issue>) => {
      // Optimistic update so drag and drop feels instant.
      setBundle((b) => (b ? { ...b, issues: b.issues.map((i) => (i.id === id ? { ...i, ...patch } : i)) } : b));
      await api(`/api/issues/${id}`, { method: "PATCH", json: patch });
      await refresh();
    },
    [refresh],
  );

  const value = useMemo<Ctx | null>(() => {
    if (!bundle) return null;
    return {
      bundle,
      refresh,
      openIssue: setOpenId,
      createIssue: (d) => setCreateDefaults(d ?? {}),
      patchIssue,
      epics: bundle.issues.filter((i) => i.type === "epic"),
      byId: new Map(bundle.issues.map((i) => [i.id, i])),
    };
  }, [bundle, refresh, patchIssue]);

  if (error) return <div className="p-8 text-red-600">{error}</div>;
  if (!value) return <div className="p-8 text-slate-500">Loading…</div>;

  return (
    <ProjectCtx.Provider value={value}>
      <div className="flex min-h-0 flex-1">
        <aside className="flex w-56 shrink-0 flex-col border-r border-slate-200 bg-white">
          <div className="border-b border-slate-100 px-4 py-4">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{value.bundle.project.key}</div>
            <div className="truncate font-semibold">{value.bundle.project.name}</div>
          </div>
          <nav className="flex flex-col gap-0.5 p-2">
            {NAV.map((n) => {
              const active = pathname.endsWith(`/${n.href}`);
              return (
                <Link
                  key={n.href}
                  href={`/p/${key}/${n.href}`}
                  className={cx(
                    "flex items-center gap-2.5 rounded-md px-2.5 py-1.5",
                    active ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-50",
                  )}
                >
                  <span className="w-4 text-center text-xs">{n.icon}</span>
                  {n.label}
                </Link>
              );
            })}
          </nav>
          <div className="mt-auto border-t border-slate-100 p-3">
            <Button variant="primary" className="w-full" onClick={() => setCreateDefaults({})}>
              + Create issue
            </Button>
            <div className="mt-3 text-xs text-slate-500">
              {value.bundle.repo ? (
                <>
                  <span className="text-emerald-600">●</span> {value.bundle.project.repo_owner}/{value.bundle.project.repo_name}
                  <div className="text-slate-400">{value.bundle.repo.prCount} PRs · {value.bundle.repo.fileCount} files</div>
                </>
              ) : (
                <Link href={`/p/${key}/settings`} className="hover:text-indigo-600">
                  <span className="text-slate-300">●</span> No codebase connected
                </Link>
              )}
            </div>
          </div>
        </aside>
        <main className="min-w-0 flex-1 overflow-auto">{children}</main>
      </div>
      {openId != null && <IssueModal id={openId} onClose={() => setOpenId(null)} />}
      {createDefaults && <CreateIssueDialog defaults={createDefaults} onClose={() => setCreateDefaults(null)} />}
    </ProjectCtx.Provider>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-6 pb-4 pt-5">
      <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}
