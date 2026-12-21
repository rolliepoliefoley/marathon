import { test } from "node:test";
import assert from "node:assert/strict";
import { backlogGroupSummary } from "./backlog.ts";

const rows = (...points) => points.map((story_points) => ({ story_points }));

test("appends the unestimated count when some issues have no story points", () => {
  assert.equal(backlogGroupSummary(rows(5, null, 8, null, 0)), "5 in backlog · 13 pts · 2 unestimated");
});

test("shows nothing extra when every issue is estimated, including 0-point issues", () => {
  assert.equal(backlogGroupSummary(rows(3, 0, 5)), "3 in backlog · 8 pts");
});

test("counts undefined story points as unestimated", () => {
  assert.equal(backlogGroupSummary([{}]), "1 in backlog · 0 pts · 1 unestimated");
});

test("handles an empty group", () => {
  assert.equal(backlogGroupSummary([]), "0 in backlog · 0 pts");
});
