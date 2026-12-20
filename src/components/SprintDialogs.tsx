"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import type { Issue, Sprint } from "@/lib/types";
import { useProject } from "./ProjectShell";
import { Button, Modal, cx } from "./ui";

export const fmtDate = (s: string | null) =>
  s ? new Date(s + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" }) : "–";

export function daysLeft(s: Sprint): number | null {
  if (!s.end_date) return null;
  const end = Date.parse(s.end_date + "T23:59:59Z");
  return Math.max(0, Math.ceil((end - Date.now()) / 86_400_000));
}

export function useSprintStats() {
  const { bundle } = useProject();
  const done = new Set(bundle.statuses.filter((s) => s.category === "done").map((s) => s.id));
  const isDone = (i: Issue) => i.status_id != null && done.has(i.status_id);
  return (sprint: Sprint) => {
    const items = bundle.issues.filter((i) => i.sprint_id === sprint.id && i.type !== "epic");
    const finished = items.filter(isDone);
    return {
      items,
      points: items.reduce((a, i) => a + (i.story_points ?? 0), 0),
      donePoints: finished.reduce((a, i) => a + (i.story_points ?? 0), 0),
      doneCount: finished.length,
      unestimated: items.filter((i) => i.story_points == null).length,
    };
  };
}

export function EditSprintDialog({ sprint, onClose }: { sprint: Sprint; onClose: () => void }) {
  const { refresh } = useProject();
  const [name, setName] = useState(sprint.name);
  const [goal, setGoal] = useState(sprint.goal);
  const [start, setStart] = useState(sprint.start_date ?? "");
  const [end, setEnd] = useState(sprint.end_date ?? "");
  const [err, setErr] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api(`/api/sprints/${sprint.id}`, { method: "PATCH", json: { name, goal, start_date: start || null, end_date: end || null } });
      await refresh();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Modal open onClose={onClose} width={480}>
      <form onSubmit={save} className="space-y-4 p-5">
        <h2 className="text-base font-semibold">Edit sprint</h2>
        <div>
          <label className="label">Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="label">Sprint goal</label>
          <textarea className="input min-h-20" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="What should this sprint achieve?" />
        </div>
        <div>
          <label className="label">Length</label>
          <div className="flex flex-wrap gap-1.5">
            {[7, 14, 21, 28].map((d) => {
              const target = start ? new Date(Date.parse(start + "T00:00:00Z") + (d - 1) * 86_400_000).toISOString().slice(0, 10) : "";
              return (
                <button
                  type="button"
                  key={d}
                  disabled={!start}
                  onClick={() => setEnd(target)}
                  className={cx("rounded-md border px-2.5 py-1 text-xs", end === target ? "border-indigo-400 bg-indigo-50 text-indigo-800" : "border-slate-200 hover:bg-slate-50")}
                >
                  {d / 7} week{d > 7 ? "s" : ""}
                </button>
              );
            })}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Start</label>
            <input type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div>
            <label className="label">End</label>
            <input type="date" className="input" value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
        </div>
        {err && <div className="rounded-md bg-red-50 px-3 py-2 text-red-700">{err}</div>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary">Save</Button>
        </div>
      </form>
    </Modal>
  );
}

export function CompleteSprintDialog({ sprint, onClose }: { sprint: Sprint; onClose: () => void }) {
  const { bundle, refresh } = useProject();
  const stats = useSprintStats()(sprint);
  const open = bundle.sprints.filter((s) => s.state === "planned");
  const [moveTo, setMoveTo] = useState<string>(open[0] ? String(open[0].id) : "new");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const unfinished = stats.items.length - stats.doneCount;

  const complete = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/sprints/${sprint.id}/complete`, {
        method: "POST",
        json: { moveTo: moveTo === "backlog" ? null : moveTo === "new" ? "new" : Number(moveTo) },
      });
      await refresh();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} width={480}>
      <div className="space-y-4 p-5">
        <h2 className="text-base font-semibold">Complete {sprint.name}</h2>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-md bg-slate-50 p-3">
            <div className="text-xs text-slate-500">Completed</div>
            <div className="text-lg font-semibold">{stats.doneCount} issues</div>
            <div className="text-xs text-slate-500">{stats.donePoints} points</div>
          </div>
          <div className="rounded-md bg-slate-50 p-3">
            <div className="text-xs text-slate-500">Unfinished</div>
            <div className="text-lg font-semibold">{unfinished} issues</div>
            <div className="text-xs text-slate-500">{stats.points - stats.donePoints} points</div>
          </div>
        </div>
        {sprint.committed_points != null && (
          <p className="text-slate-600">
            Committed {sprint.committed_points} points at the start; {stats.donePoints} will count toward velocity.
          </p>
        )}
        {unfinished > 0 && (
          <div>
            <label className="label">Move unfinished issues to</label>
            <select className="input" value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
              {open.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
              <option value="new">A new sprint</option>
              <option value="backlog">Backlog</option>
            </select>
            <p className="mt-1 text-xs text-slate-500">
              Carried-over items are remembered, and future AI estimates size similar work up.
            </p>
          </div>
        )}
        {err && <div className="rounded-md bg-red-50 px-3 py-2 text-red-700">{err}</div>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy} onClick={complete}>{busy ? "Completing…" : "Complete sprint"}</Button>
        </div>
      </div>
    </Modal>
  );
}
