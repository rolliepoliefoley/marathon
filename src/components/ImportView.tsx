"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import type { AppSettings, Job } from "@/lib/types";
import { PageHeader, useProject } from "./ProjectShell";
import { Avatar, Button, Points, TypeIcon, cx } from "./ui";

export function ImportView() {
  const { bundle, refresh, openIssue } = useProject();
  const key = bundle.project.key;
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [history, setHistory] = useState<Job[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadHistory = useCallback(() => api<Job[]>(`/api/projects/${key}/import`).then(setHistory), [key]);
  useEffect(() => {
    void loadHistory();
    void api<AppSettings>("/api/settings").then(setSettings);
  }, [loadHistory]);

  // Poll the running job and refresh the bundle so items stream into view as they're created.
  useEffect(() => {
    if (!job || job.status === "done" || job.status === "error") return;
    const t = setInterval(async () => {
      const j = await api<Job>(`/api/jobs/${job.id}`);
      setJob(j);
      await refresh();
      if (j.status === "done" || j.status === "error") void loadHistory();
    }, 1200);
    return () => clearInterval(t);
  }, [job, refresh, loadHistory]);

  const start = async () => {
    setErr(null);
    const form = new FormData();
    if (file) form.append("file", file);
    else form.append("text", text);
    try {
      const { jobId } = await api<{ jobId: string }>(`/api/projects/${key}/import`, { method: "POST", body: form });
      setJob(await api<Job>(`/api/jobs/${jobId}`));
      setFile(null);
      setText("");
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const running = job && (job.status === "queued" || job.status === "running");
  const created = job ? bundle.issues.filter((i) => i.source_doc_id === job.doc_id) : [];
  const providerLabel = settings
    ? settings.aiProvider === "claude"
      ? `Claude (${settings.claudeModel})`
      : settings.aiProvider === "openai"
        ? `OpenAI (${settings.openaiModel})`
        : "Offline demo provider"
    : "…";
  const providerMissing =
    settings && ((settings.aiProvider === "claude" && !settings.configured.anthropic) || (settings.aiProvider === "openai" && !settings.configured.openai));

  return (
    <div className="pb-10">
      <PageHeader title="Import PRD / BRD" />
      <div className="grid gap-6 px-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="space-y-4">
          <div className="card space-y-1.5 p-4 text-slate-600">
            <div className="font-medium text-slate-800">How it works</div>
            <ol className="list-decimal space-y-1 pl-5">
              <li>The document is broken into epics, stories and tasks, grounded in your codebase.</li>
              <li>Each epic&apos;s items land in the backlog, then go through AI planning poker: frontend, backend and QA personas vote, calibrated on similar merged PRs and your team&apos;s completed work.</li>
              <li>Each item gets an assignee suggestion (or auto-assignment) from who has done similar work.</li>
            </ol>
            <div className="flex flex-wrap gap-x-4 gap-y-1 pt-2 text-xs">
              <span>
                Model: <b className={cx(providerMissing && "text-amber-600")}>{providerLabel}</b>{" "}
                <Link href="/settings" className="text-indigo-600 hover:underline">change</Link>
              </span>
              <span>
                Codebase:{" "}
                {bundle.repo ? (
                  <b>{bundle.project.repo_owner}/{bundle.project.repo_name} ({bundle.repo.prCount} PRs)</b>
                ) : (
                  <Link href={`/p/${key}/settings`} className="text-amber-600 hover:underline">not connected - estimates will be less calibrated</Link>
                )}
              </span>
              <span>Assignment: <b>{bundle.project.board_config.assignMode}</b></span>
            </div>
            {providerMissing && (
              <p className="pt-1 text-xs text-amber-700">
                No credentials found for this provider. See AI settings for setup, or switch to the demo provider to try the flow.
              </p>
            )}
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files[0];
              if (f) setFile(f);
            }}
            onClick={() => inputRef.current?.click()}
            className={cx(
              "flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed px-6 py-10 text-center transition",
              dragOver ? "border-indigo-400 bg-indigo-50" : "border-slate-300 bg-white hover:border-slate-400",
            )}
          >
            <input ref={inputRef} type="file" accept=".md,.markdown,.txt,.pdf,.docx" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <div className="text-2xl text-indigo-500">✦</div>
            {file ? (
              <div className="font-medium">{file.name} <span className="font-normal text-slate-500">({Math.round(file.size / 1024)} KB)</span></div>
            ) : (
              <>
                <div className="font-medium">Drop a PRD or BRD here</div>
                <div className="text-slate-500">Markdown, text, PDF or Word (.docx)</div>
              </>
            )}
          </div>
          {bundle.repo?.demo && !file && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sky-900">
              <span>
                Demo: try the sample PRD, <b>Shared Trip Budget &amp; Expense Splitting</b>.
              </span>
              <span className="flex gap-2">
                <a className="text-xs underline" href="/demo/trailhead-shared-budget-prd.md" target="_blank" rel="noreferrer">
                  Read it
                </a>
                <Button
                  size="sm"
                  onClick={async () => {
                    const res = await fetch("/demo/trailhead-shared-budget-prd.md");
                    setFile(new File([await res.text()], "trailhead-shared-budget-prd.md", { type: "text/markdown" }));
                  }}
                >
                  Use sample PRD
                </Button>
              </span>
            </div>
          )}
          <div className="text-center text-xs text-slate-400">or paste it</div>
          <textarea
            className="input min-h-40 font-mono text-xs"
            placeholder="# Product requirements…"
            value={text}
            disabled={!!file}
            onChange={(e) => setText(e.target.value)}
          />
          {err && <div className="rounded-md bg-red-50 px-3 py-2 text-red-700">{err}</div>}
          <div className="flex justify-end gap-2">
            {file && <Button variant="ghost" onClick={() => setFile(null)}>Clear file</Button>}
            <Button variant="primary" disabled={!!running || (!file && text.trim().length < 40)} onClick={start}>
              {running ? "Working…" : "Break down & estimate"}
            </Button>
          </div>
        </div>

        <div className="space-y-4">
          {job ? (
            <div className="card overflow-hidden">
              <div className="border-b border-slate-100 p-4">
                <div className="flex items-center justify-between">
                  <div className="font-medium">{job.status === "done" ? "Backlog ready" : job.status === "error" ? "Import failed" : job.stage || "Starting…"}</div>
                  <span className="text-xs text-slate-500">
                    {job.total ? `${job.progress}/${job.total} estimated` : ""}
                  </span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={cx("h-full transition-all", job.status === "error" ? "bg-red-500" : "bg-indigo-500", !job.total && running && "w-1/3 animate-pulse")}
                    style={job.total ? { width: `${(job.progress / job.total) * 100}%` } : undefined}
                  />
                </div>
                {job.error && <div className="mt-2 text-red-700">{job.error}</div>}
              </div>
              <div className="max-h-[52vh] divide-y divide-slate-100 overflow-auto">
                {created.map((i) => (
                  <button
                    key={i.id}
                    onClick={() => openIssue(i.id)}
                    className={cx("flex w-full items-center gap-2 px-4 py-2 text-left hover:bg-slate-50", i.type === "epic" && "bg-violet-50/50 font-medium")}
                    style={{ paddingLeft: i.type === "epic" ? 16 : 36 }}
                  >
                    <TypeIcon type={i.type} />
                    <span className="w-14 shrink-0 text-xs font-normal text-slate-500">{i.key}</span>
                    <span className="flex-1 truncate">{i.title}</span>
                    {i.type !== "epic" &&
                      (i.ai_points == null ? (
                        <span className="text-xs text-slate-400">estimating…</span>
                      ) : (
                        <>
                          {(i.assignee || i.ai_assignee) && (
                            <span className={cx(!i.assignee && "opacity-40")} title={i.ai_assignee_reason ?? ""}>
                              <Avatar name={i.assignee ?? i.ai_assignee} size={20} />
                            </span>
                          )}
                          <Points issue={i} />
                        </>
                      ))}
                  </button>
                ))}
              </div>
              <details className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
                <summary className="cursor-pointer">Log</summary>
                <pre className="mt-2 whitespace-pre-wrap font-mono">{job.log.join("\n")}</pre>
              </details>
              {job.status === "done" && (
                <div className="flex justify-end gap-2 border-t border-slate-100 p-3">
                  <Link href={`/p/${key}/backlog`}><Button variant="primary">Open backlog</Button></Link>
                </div>
              )}
            </div>
          ) : (
            <div className="card p-6 text-slate-500">Generated epics and stories will appear here as they&apos;re created and estimated.</div>
          )}
          {history.length > 0 && (
            <div className="card p-4">
              <div className="mb-2 font-medium">Previous imports</div>
              <ul className="space-y-1 text-xs text-slate-600">
                {history.map((h) => (
                  <li key={h.id} className="flex justify-between gap-2">
                    <button className="hover:text-indigo-600" onClick={() => setJob(h)}>
                      {new Date(h.created_at + "Z").toLocaleString()}
                    </button>
                    <span className={cx(h.status === "error" ? "text-red-600" : h.status === "done" ? "text-emerald-600" : "")}>
                      {h.status}{h.total ? ` · ${h.total} items` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
