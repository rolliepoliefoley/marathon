import "server-only";
import { z } from "zod";
import type { AIProvider } from "./provider";

export const BreakdownSchema = z.object({
  summary: z.string(),
  epics: z.array(
    z.object({
      title: z.string(),
      description: z.string(),
      stories: z.array(
        z.object({
          type: z.enum(["story", "task", "bug"]),
          title: z.string(),
          description: z.string(),
          acceptance_criteria: z.array(z.string()),
          priority: z.enum(["highest", "high", "medium", "low", "lowest"]),
          areas: z.array(z.string()),
        }),
      ),
    }),
  ),
});
export type Breakdown = z.infer<typeof BreakdownSchema>;

const SYSTEM = `You are a senior product-minded engineering lead turning a product or business requirements document (PRD/BRD) into a Jira-style backlog.

Produce epics, each containing user stories and technical tasks:
- An epic is a coherent, shippable capability. Aim for 2-8 epics depending on scope.
- Stories are user-facing slices written as "As a <role>, I want <goal> so that <benefit>" in the description, with a short imperative title. Tasks are technical work (migrations, infra, refactors, instrumentation) that a story depends on. Use "bug" only when the document describes existing broken behaviour.
- Each item must be small enough to finish in one sprint. Split anything larger.
- Give 2-5 testable acceptance criteria per item.
- When a codebase summary is provided, ground items in it: name the modules, directories or files each item likely touches in "areas", and add enabling tasks the existing code implies (e.g. schema changes, API endpoints, feature flags). When no codebase is connected, describe areas as logical components.
- Cover non-functional requirements stated in the document (security, performance, analytics, accessibility) as their own tasks.
- Don't invent requirements the document doesn't support; list open questions in the summary instead.`;

export async function breakdownDocument(provider: AIProvider, doc: string, repoContext: string): Promise<Breakdown> {
  return provider.generateJSON({
    name: "backlog_breakdown",
    schema: BreakdownSchema,
    system: SYSTEM,
    prompt: `<codebase>\n${repoContext}\n</codebase>\n\n<document>\n${doc}\n</document>\n\nBreak this document down into epics, stories and tasks.`,
  });
}

/** Offline breakdown for the demo provider: headings become epics, bullets/sub-headings become stories. */
export function heuristicBreakdown(doc: string): Breakdown {
  const lines = doc.split(/\r?\n/);
  const epics: Breakdown["epics"] = [];
  let cur: Breakdown["epics"][number] | null = null;
  const pushStory = (title: string) => {
    if (!cur) {
      cur = { title: "General", description: "", stories: [] };
      epics.push(cur);
    }
    const t = title.replace(/^[-*+\d.)\s[\]x]+/i, "").trim();
    if (t.length < 4) return;
    const isTask = /\b(migrat|schema|infra|deploy|refactor|instrument|logging|api|endpoint|index|ci)\w*/i.test(t);
    cur.stories.push({
      type: /\b(bug|broken|fix)\b/i.test(t) ? "bug" : isTask ? "task" : "story",
      title: t.length > 90 ? `${t.slice(0, 87)}...` : t,
      description: t,
      acceptance_criteria: [`${t} works as described in the document`],
      priority: /\b(must|critical|p0)\b/i.test(t) ? "high" : "medium",
      areas: [],
    });
  };
  for (const raw of lines) {
    const line = raw.trim();
    const h = line.match(/^(#{1,2})\s+(.*)/);
    if (h) {
      if (epics.length === 0 && h[1] === "#" && lines.some((l) => /^##\s/.test(l.trim()))) continue; // document title
      cur = { title: h[2].trim(), description: "", stories: [] };
      epics.push(cur);
      continue;
    }
    if (/^###\s+/.test(line)) pushStory(line.replace(/^###\s+/, ""));
    else if (/^([-*+]|\d+[.)])\s+/.test(line)) pushStory(line);
    else if (cur && line && !cur.description) cur.description = line;
  }
  return {
    summary: "Generated offline by the demo provider from headings and bullet points.",
    epics: epics.filter((e) => e.stories.length > 0),
  };
}
