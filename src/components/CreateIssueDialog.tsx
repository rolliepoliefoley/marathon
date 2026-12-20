"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import { PRIORITIES, type Issue, type IssueType } from "@/lib/types";
import { useProject } from "./ProjectShell";
import { teamNames } from "./IssueModal";
import { Button, Modal, typeLabel } from "./ui";

export function CreateIssueDialog({ defaults, onClose }: { defaults: Partial<Issue>; onClose: () => void }) {
  const { bundle, epics, refresh, openIssue } = useProject();
  const types = bundle.project.board_config.enabledTypes;
  const [type, setType] = useState<IssueType>(defaults.type ?? (types.includes("story") ? "story" : types[0]));
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState(defaults.priority ?? "medium");
  const [parentId, setParentId] = useState<number | "">(defaults.parent_id ?? "");
  const [statusId, setStatusId] = useState<number>(defaults.status_id ?? bundle.statuses[0]?.id);
  const [assignee, setAssignee] = useState(defaults.assignee ?? "");
  const [sprintId, setSprintId] = useState<number | "">(defaults.sprint_id ?? "");
  const openSprints = bundle.sprints.filter((s) => s.state !== "closed");
  const [estimate, setEstimate] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const issue = await api<Issue>(`/api/projects/${bundle.project.key}/issues`, {
        method: "POST",
        json: {
          type,
          title,
          description,
          priority,
          parent_id: parentId === "" ? null : parentId,
          status_id: statusId,
          assignee: assignee.trim() || null,
          sprint_id: type === "epic" || sprintId === "" ? null : sprintId,
          estimate: estimate && type !== "epic",
        },
      });
      await refresh();
      onClose();
      openIssue(issue.id);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} width={560}>
      <form onSubmit={submit} className="space-y-4 p-5">
        <h2 className="text-base font-semibold">Create issue</h2>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Type</label>
            <select className="input" value={type} onChange={(e) => setType(e.target.value as IssueType)}>
              {types.map((t) => (
                <option key={t} value={t}>
                  {typeLabel(t)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Status</label>
            <select className="input" value={statusId} onChange={(e) => setStatusId(Number(e.target.value))}>
              {bundle.statuses.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="label">Summary</label>
          <input autoFocus className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs to be done?" />
        </div>
        <div>
          <label className="label">Description</label>
          <textarea className="input min-h-28" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="label">Priority</label>
            <select className="input" value={priority} onChange={(e) => setPriority(e.target.value as Issue["priority"])}>
              {PRIORITIES.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </div>
          {type !== "epic" && (
            <div>
              <label className="label">Epic</label>
              <select className="input" value={parentId} onChange={(e) => setParentId(e.target.value === "" ? "" : Number(e.target.value))}>
                <option value="">None</option>
                {epics.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.key} {e.title}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="label">Assignee</label>
            <input className="input" list="create-team" value={assignee} onChange={(e) => setAssignee(e.target.value)} placeholder="Auto / none" />
            <datalist id="create-team">
              {teamNames(bundle).map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>
        </div>
        {type !== "epic" && openSprints.length > 0 && (
          <div>
            <label className="label">Sprint</label>
            <select className="input" value={sprintId} onChange={(e) => setSprintId(e.target.value === "" ? "" : Number(e.target.value))}>
              <option value="">Backlog</option>
              {openSprints.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.state === "active" ? " (active)" : ""}
                </option>
              ))}
            </select>
          </div>
        )}
        {type !== "epic" && (
          <label className="flex items-center gap-2 text-slate-600">
            <input type="checkbox" checked={estimate} onChange={(e) => setEstimate(e.target.checked)} />
            Estimate story points with AI planning poker
          </label>
        )}
        {err && <div className="rounded-md bg-red-50 px-3 py-2 text-red-700">{err}</div>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy || !title.trim()}>
            {busy ? (estimate && type !== "epic" ? "Creating & estimating…" : "Creating…") : "Create"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
