"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { Issue } from "@/lib/types";
import { useProject } from "./ProjectShell";
import { Button, Modal, TypeIcon, cx } from "./ui";

const shortName = (f: string, max = 22) => {
  const base = f.replace(/\.(pdf|docx?|md|markdown|txt)$/i, "");
  return base.length > max ? base.slice(0, max - 1) + "…" : base;
};

/** "from: <document>" tag for issues created by a PRD/BRD import. Click opens the document. */
export function SourceDocTag({ issue, compact }: { issue: Pick<Issue, "source_doc_id">; compact?: boolean }) {
  const { bundle } = useProject();
  const [open, setOpen] = useState(false);
  const doc = issue.source_doc_id != null ? bundle.documents.find((d) => d.id === issue.source_doc_id) : null;
  if (!doc) return null;
  return (
    <>
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        title={`Created from ${doc.filename} (imported ${new Date(doc.created_at + "Z").toLocaleDateString()})`}
        className={cx(
          "inline-flex shrink-0 items-center gap-1 rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium text-sky-800 hover:border-sky-400",
          compact && "max-w-36",
        )}
      >
        <span aria-hidden>📄</span>
        <span className="truncate">{compact ? shortName(doc.filename, 16) : `from: ${shortName(doc.filename, 40)}`}</span>
      </button>
      {open && <DocumentViewer docId={doc.id} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Tiny marker for dense places like board cards; the full tag lives in the issue window. */
export function SourceDocIcon({ issue }: { issue: Pick<Issue, "source_doc_id"> }) {
  const { bundle } = useProject();
  const doc = issue.source_doc_id != null ? bundle.documents.find((d) => d.id === issue.source_doc_id) : null;
  if (!doc) return null;
  return (
    <span title={`From ${doc.filename}`} className="shrink-0 text-[11px]" aria-label={`From ${doc.filename}`}>
      📄
    </span>
  );
}

export function DocumentViewer({ docId, onClose }: { docId: number; onClose: () => void }) {
  const { bundle, openIssue } = useProject();
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const doc = bundle.documents.find((d) => d.id === docId);
  const created = bundle.issues.filter((i) => i.source_doc_id === docId);
  const epics = created.filter((i) => i.type === "epic");
  const pts = created.reduce((a, i) => a + (i.type === "epic" ? 0 : (i.story_points ?? 0)), 0);

  useEffect(() => {
    api<{ text: string }>(`/api/documents/${docId}`)
      .then((d) => setText(d.text))
      .catch((e) => setErr(e.message));
  }, [docId]);

  return (
    <Modal open onClose={onClose} width={860}>
      <div className="grid max-h-[80vh] grid-cols-[1fr_280px]">
        <div className="flex min-h-0 flex-col p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Source document</div>
          <h2 className="mt-0.5 text-base font-semibold">📄 {doc?.filename ?? "Document"}</h2>
          {doc && <p className="text-xs text-slate-500">Imported {new Date(doc.created_at + "Z").toLocaleString()}</p>}
          <div className="mt-3 min-h-0 flex-1 overflow-auto rounded-md border border-slate-200 bg-slate-50 p-4">
            {err ? (
              <p className="text-red-700">{err}</p>
            ) : text == null ? (
              <p className="text-slate-500">Loading…</p>
            ) : (
              <pre className="whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-slate-800">{text}</pre>
            )}
          </div>
        </div>
        <div className="flex min-h-0 flex-col border-l border-slate-100 bg-slate-50/60 p-5">
          <div className="label">Created from this document</div>
          <p className="text-slate-600">
            {epics.length} epic{epics.length === 1 ? "" : "s"}, {created.length - epics.length} items · {pts} pts
          </p>
          <div className="mt-3 min-h-0 flex-1 space-y-0.5 overflow-auto">
            {epics.map((e) => (
              <div key={e.id}>
                <button
                  onClick={() => {
                    onClose();
                    openIssue(e.id);
                  }}
                  className="flex w-full items-center gap-1.5 rounded px-1 py-1 text-left font-medium hover:bg-white hover:text-indigo-700"
                >
                  <TypeIcon type="epic" /> <span className="truncate">{e.title}</span>
                </button>
                {created
                  .filter((i) => i.parent_id === e.id)
                  .map((i) => (
                    <button
                      key={i.id}
                      onClick={() => {
                        onClose();
                        openIssue(i.id);
                      }}
                      className="flex w-full items-center gap-1.5 rounded py-0.5 pl-5 pr-1 text-left text-[13px] hover:bg-white hover:text-indigo-700"
                    >
                      <span className="w-14 shrink-0 text-xs text-slate-500">{i.key}</span>
                      <span className="truncate">{i.title}</span>
                    </button>
                  ))}
              </div>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <Link href={`/p/${bundle.project.key}/backlog?doc=${docId}`} onClick={onClose}>
              <Button size="sm">Show in backlog</Button>
            </Link>
            <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
