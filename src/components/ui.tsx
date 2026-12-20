"use client";
import { useEffect, type ReactNode } from "react";
import type { Issue, IssueType, Priority } from "@/lib/types";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function Button({
  children,
  variant = "secondary",
  size = "md",
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md" }) {
  return (
    <button
      {...rest}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-7 px-2 text-xs" : "h-8 px-3 text-sm",
        variant === "primary" && "bg-indigo-600 text-white hover:bg-indigo-700",
        variant === "secondary" && "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
        variant === "ghost" && "text-slate-600 hover:bg-slate-100",
        variant === "danger" && "border border-red-200 bg-white text-red-600 hover:bg-red-50",
        className,
      )}
    >
      {children}
    </button>
  );
}

const TYPE_STYLE: Record<IssueType, { bg: string; glyph: string; label: string }> = {
  epic: { bg: "bg-violet-600", glyph: "⚡", label: "Epic" },
  story: { bg: "bg-emerald-600", glyph: "▮", label: "Story" },
  task: { bg: "bg-sky-600", glyph: "✓", label: "Task" },
  bug: { bg: "bg-red-600", glyph: "●", label: "Bug" },
  subtask: { bg: "bg-slate-500", glyph: "↳", label: "Sub-task" },
};

export function TypeIcon({ type, className }: { type: IssueType; className?: string }) {
  const s = TYPE_STYLE[type];
  return (
    <span title={s.label} className={cx("inline-grid h-4 w-4 shrink-0 place-items-center rounded-[3px] text-[9px] leading-none text-white", s.bg, className)}>
      {s.glyph}
    </span>
  );
}
export const typeLabel = (t: IssueType) => TYPE_STYLE[t].label;

const PRIO: Record<Priority, { color: string; glyph: string }> = {
  highest: { color: "text-red-600", glyph: "⇈" },
  high: { color: "text-orange-500", glyph: "↑" },
  medium: { color: "text-amber-500", glyph: "=" },
  low: { color: "text-sky-500", glyph: "↓" },
  lowest: { color: "text-sky-400", glyph: "⇊" },
};
export function PriorityIcon({ priority }: { priority: Priority }) {
  const p = PRIO[priority] ?? PRIO.medium;
  return (
    <span title={`${priority} priority`} className={cx("w-3 text-center font-bold leading-none", p.color)}>
      {p.glyph}
    </span>
  );
}

const AVATAR_COLORS = ["bg-rose-500", "bg-amber-500", "bg-emerald-500", "bg-sky-500", "bg-violet-500", "bg-fuchsia-500", "bg-teal-500", "bg-indigo-500"];
export function Avatar({ name, size = 22 }: { name: string | null; size?: number }) {
  if (!name)
    return (
      <span title="Unassigned" style={{ width: size, height: size }} className="inline-block shrink-0 rounded-full border border-dashed border-slate-300 bg-slate-50" />
    );
  const h = [...name].reduce((a, c) => a + c.charCodeAt(0), 0);
  const initials = name.split(/[\s._-]+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  return (
    <span
      title={name}
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      className={cx("inline-grid shrink-0 place-items-center rounded-full font-semibold text-white", AVATAR_COLORS[h % AVATAR_COLORS.length])}
    >
      {initials}
    </span>
  );
}

export function Points({ issue }: { issue: Issue }) {
  if (issue.story_points == null) return null;
  const ai = issue.ai_points != null && issue.ai_points === issue.story_points;
  return (
    <span
      title={ai ? `AI estimate (${Math.round((issue.ai_confidence ?? 0) * 100)}% confidence)` : "Story points"}
      className={cx(
        "inline-flex h-5 min-w-5 items-center justify-center gap-0.5 rounded-full px-1.5 text-[11px] font-semibold",
        ai ? "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200" : "bg-slate-100 text-slate-700",
      )}
    >
      {ai && <span className="text-[9px]">✦</span>}
      {issue.story_points}
    </span>
  );
}

export function Modal({ open, onClose, children, width = 720 }: { open: boolean; onClose: () => void; children: ReactNode; width?: number }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-6 pt-[8vh]" onMouseDown={onClose}>
      <div style={{ maxWidth: width }} className="w-full rounded-xl bg-white shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-2 px-6 py-12 text-center">
      <div className="font-medium text-slate-800">{title}</div>
      <div className="max-w-md text-slate-500">{children}</div>
    </div>
  );
}
