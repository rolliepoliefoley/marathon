"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { AIProviderName, AppSettings } from "@/lib/types";
import { Button, cx } from "./ui";

const PROVIDERS: { id: AIProviderName; name: string; desc: string }[] = [
  { id: "claude", name: "Claude (default)", desc: "Anthropic API. Best results for breakdown and estimation." },
  { id: "openai", name: "OpenAI", desc: "OpenAI API with structured outputs." },
  { id: "demo", name: "Offline demo", desc: "No API calls: headings become epics, sizes come from heuristics. For trying the flow." },
];

export function AppSettingsView() {
  const [s, setS] = useState<AppSettings | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    void api<AppSettings>("/api/settings").then(setS);
  }, []);
  if (!s) return <div className="p-8 text-slate-500">Loading…</div>;

  const save = async (patch: Partial<AppSettings>) => {
    setS(await api<AppSettings>("/api/settings", { method: "PUT", json: patch }));
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-6 py-8">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">AI settings</h1>
        <p className="mt-1 text-slate-500">Used for PRD breakdown and planning-poker estimates across all projects. {saved && <span className="text-emerald-600">Saved.</span>}</p>
      </div>

      <div className="grid gap-3">
        {PROVIDERS.map((p) => {
          const configured = p.id === "demo" || (p.id === "claude" ? s.configured.anthropic : s.configured.openai);
          return (
            <button
              key={p.id}
              onClick={() => save({ aiProvider: p.id })}
              className={cx("card flex items-start gap-3 p-4 text-left", s.aiProvider === p.id ? "border-indigo-400 ring-2 ring-indigo-500/20" : "hover:border-slate-300")}
            >
              <span className={cx("mt-0.5 h-4 w-4 shrink-0 rounded-full border-2", s.aiProvider === p.id ? "border-indigo-600 bg-indigo-600 shadow-[inset_0_0_0_2px_white]" : "border-slate-300")} />
              <div className="flex-1">
                <div className="font-medium">{p.name}</div>
                <div className="text-slate-500">{p.desc}</div>
              </div>
              <span className={cx("text-xs", configured ? "text-emerald-600" : "text-amber-600")}>{configured ? "● ready" : "● no credentials"}</span>
            </button>
          );
        })}
      </div>

      <div className="card grid gap-4 p-4 md:grid-cols-2">
        <div>
          <label className="label">Claude model</label>
          <input className="input" defaultValue={s.claudeModel} onBlur={(e) => e.target.value !== s.claudeModel && save({ claudeModel: e.target.value })} />
        </div>
        <div>
          <label className="label">OpenAI model</label>
          <input className="input" defaultValue={s.openaiModel} onBlur={(e) => e.target.value !== s.openaiModel && save({ openaiModel: e.target.value })} />
        </div>
      </div>

      <div className="card space-y-2 p-4 text-slate-600">
        <div className="font-medium text-slate-800">Credentials</div>
        <p>
          <b>Claude:</b> sign in once with <code className="rounded bg-slate-100 px-1">ant auth login</code> in a terminal, or set{" "}
          <code className="rounded bg-slate-100 px-1">ANTHROPIC_API_KEY</code> in <code className="rounded bg-slate-100 px-1">.env.local</code>.
        </p>
        <p>
          <b>OpenAI:</b> set <code className="rounded bg-slate-100 px-1">OPENAI_API_KEY</code> in <code className="rounded bg-slate-100 px-1">.env.local</code>.
        </p>
        <p>
          <b>GitHub:</b> set <code className="rounded bg-slate-100 px-1">GITHUB_TOKEN</code> {s.configured.github ? <span className="text-emerald-600">(found)</span> : <span className="text-amber-600">(not set)</span>} for private repos and PR size stats.
        </p>
        <p className="text-xs text-slate-500">Restart the dev server after editing .env.local.</p>
        <Button size="sm" onClick={() => api<AppSettings>("/api/settings").then(setS)}>Recheck</Button>
      </div>
    </div>
  );
}
