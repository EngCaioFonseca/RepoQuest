import { describe, expect, it } from "vitest";
import type { ContributionEvidence } from "@/lib/contracts";
import { isMergedPullRequest } from "./evidence";

const base: ContributionEvidence = {
  id: "e", actor: { login: "u", id: 1 }, repositoryId: "a/b", kind: "pull_request", track: "engineering", title: "e",
  url: "https://github.com/a/b/pull/1", occurredAt: "2026-01-01T00:00:00Z", state: "merged", xp: 120, reason: "r",
};

describe("isMergedPullRequest", () => {
  it("accepts only pull requests in the merged state", () => {
    expect(isMergedPullRequest(base)).toBe(true);
    expect(isMergedPullRequest({ ...base, state: "open" })).toBe(false);
    expect(isMergedPullRequest({ ...base, state: "closed" })).toBe(false);
    expect(isMergedPullRequest({ ...base, kind: "review", track: "review", state: "submitted" })).toBe(false);
  });
});
