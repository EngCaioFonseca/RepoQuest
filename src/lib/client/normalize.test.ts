import { describe, expect, it } from "vitest";
import { buildDemoDashboard } from "@/lib/domain/demo";
import { normalizeDashboard } from "./normalize";

describe("normalizeDashboard", () => {
  it("preserves contract EvidenceKind values on contributions", () => {
    const base = buildDemoDashboard({ kind: "global" }, new Date("2024-04-01T12:00:00Z"));
    const view = normalizeDashboard({
      ...base,
      evidence: [
        {
          id: "pr-1",
          actor: { login: "hero", id: 1 },
          repositoryId: "chaoss/8Knot",
          kind: "pull_request",
          track: "engineering",
          title: "Fix widget",
          url: "https://github.com/chaoss/8Knot/pull/1",
          occurredAt: "2026-01-03T00:00:00.000Z",
          state: "merged",
          xp: 50,
          reason: "Merged pull request",
        },
        {
          id: "rev-1",
          actor: { login: "hero", id: 1 },
          repositoryId: "chaoss/8Knot",
          kind: "review",
          track: "review",
          title: "Review PR #2",
          url: "https://github.com/chaoss/8Knot/pull/2#pullrequestreview-1",
          occurredAt: "2026-01-02T00:00:00.000Z",
          state: "submitted",
          xp: 25,
          reason: "Submitted review",
        },
        {
          id: "iss-1",
          actor: { login: "hero", id: 1 },
          repositoryId: "chaoss/8Knot",
          kind: "issue",
          track: "documentation",
          title: "Document setup",
          url: "https://github.com/chaoss/8Knot/issues/3",
          occurredAt: "2026-01-01T00:00:00.000Z",
          state: "closed",
          xp: 20,
          reason: "Closed issue",
        },
      ],
    });

    expect(view.contributions.map((c) => c.kind)).toEqual(["pull_request", "review", "issue"]);
  });
});
