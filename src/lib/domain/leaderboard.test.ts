import { describe, expect, it } from "vitest";
import { assembleLeaderboard, githubIdFromContributorId, idsToResolve, rankContributors, type ContributorTally } from "./leaderboard";

/** Builds a CollectOSS GitHub contributor UUID: platform byte 1, then the user id in 4 big-endian bytes. */
function githubUuid(userId: number): string {
  const hex = `01${userId.toString(16).padStart(8, "0")}${"0".repeat(22)}`;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const tally = (contributorId: string, commits: number, extra: Partial<ContributorTally> = {}): ContributorTally => ({
  contributorId, commits, pullRequests: 0, issues: 0, comments: 0, ...extra,
});

describe("githubIdFromContributorId", () => {
  it("decodes the GitHub user id from a CollectOSS GitHub UUID", () => {
    expect(githubIdFromContributorId(githubUuid(15))).toBe(15);
    expect(githubIdFromContributorId(githubUuid(123456789))).toBe(123456789);
    expect(githubIdFromContributorId(githubUuid(123456789).toUpperCase())).toBe(123456789);
  });

  it("returns null for other platforms, unresolvable ids and malformed input", () => {
    expect(githubIdFromContributorId("02000000-0f00-0000-0000-000000000000")).toBeNull();
    expect(githubIdFromContributorId("00000000-0000-0000-0000-000000000000")).toBeNull();
    expect(githubIdFromContributorId("01000000-0000-0000-0000-000000000000")).toBeNull();
    expect(githubIdFromContributorId("not-a-uuid")).toBeNull();
  });
});

describe("rankContributors", () => {
  it("merges duplicate ids, drops empty rows and orders by total then commits", () => {
    const ranked = rankContributors([
      tally(githubUuid(1), 2, { issues: 3 }),
      tally(githubUuid(2), 5),
      tally(githubUuid(1).toUpperCase(), 1),
      tally(githubUuid(3), 0),
      tally("02000000-0000-0000-0000-000000000000", 0, { comments: 1 }),
    ]);
    expect(ranked.map((entry) => [entry.position, entry.githubId, entry.total])).toEqual([
      [1, 1, 6],
      [2, 2, 5],
      [3, null, 1],
    ]);
  });

  it("breaks equal totals by commits, then by GitHub id", () => {
    const ranked = rankContributors([tally(githubUuid(9), 1, { issues: 1 }), tally(githubUuid(8), 2), tally(githubUuid(7), 2)]);
    expect(ranked.map((entry) => entry.githubId)).toEqual([7, 8, 9]);
  });
});

describe("assembleLeaderboard", () => {
  const ranked = rankContributors([tally(githubUuid(1), 9), tally(githubUuid(2), 5), tally(githubUuid(3), 1)]);
  const identities = new Map([[1, { login: "alice", avatarUrl: "https://avatars.githubusercontent.com/u/1" }], [3, { login: "carol", avatarUrl: null }]]);
  const base = { repositoryId: "chaoss/8Knot", generatedAt: "2026-12-05T00:00:00.000Z", ranked, identities, warnings: [] };

  it("cuts to the limit and reports the active contributor below the cut separately", () => {
    const board = assembleLeaderboard({ ...base, you: { githubId: 3, login: "carol" }, limit: 2 });
    expect(board.contributorCount).toBe(3);
    expect(board.entries.map((entry) => entry.login)).toEqual(["alice", null]);
    expect(board.entries.some((entry) => entry.isYou)).toBe(false);
    expect(board.you).toMatchObject({ position: 3, login: "carol", isYou: true });
  });

  it("marks the active contributor inside the cut by login when the id is unknown", () => {
    const board = assembleLeaderboard({ ...base, you: { githubId: null, login: "ALICE" }, limit: 2 });
    expect(board.entries[0].isYou).toBe(true);
    expect(board.you).toBeNull();
  });

  it("lists the ids to resolve: the shown entries plus the active contributor", () => {
    expect(idsToResolve(ranked, 1, 3)).toEqual([1, 3]);
    expect(idsToResolve(ranked, 1, 42)).toEqual([1]);
  });
});
