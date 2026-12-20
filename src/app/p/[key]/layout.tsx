import { Suspense } from "react";
import { ProjectShell } from "@/components/ProjectShell";

// Project pages load their data client-side, so there is no instant static shell to validate.
export const instant = false;

export default function Layout({ children }: LayoutProps<"/p/[key]">) {
  return (
    <Suspense fallback={<div className="p-8 text-slate-500">Loading…</div>}>
      <ProjectShell>{children}</ProjectShell>
    </Suspense>
  );
}
