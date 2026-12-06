import { describe, expect, it } from "vitest";
import { deriveRelicVault } from "./relics";
import type { DashboardView } from "./types";

function makeView(overrides: Partial<DashboardView> = {}): DashboardView {
  return {
    mode: "live",
    liveSyncAvailable: true,
    scope: { kind: "global" },
    trackedRepositories: ["owner/alpha", "owner/beta"],
    generatedAt: "2026-11-20T00:00:00.000Z",
    lastSyncedAt: "2026-11-20T00:00:00.000Z",
    profile: { username: "hero", displayName: "Hero", avatarUrl: null },
    totalXp: 0,
    level: 1,
    levelXp: 0,
    nextLevelXp: 120,
    rank: "E",
    title: "Contributor",
    titles: [],
    nextRankRequirement: "Submit one qualifying contribution.",
    scoringVersion: "v2",
    tracks: [],
    repositories: [],
    contributions: [],
    achievements: [],
    quests: [
      { id: "q1", chainId: "engineering", tier: 1, title: "Forge 5", description: "desc", track: "engineering", progress: 2, target: 5, completed: false, rewardXp: 0, reward: { id: "r1", name: "Forge Hammer", rarity: "common", icon: "🔨", description: "desc" }, recommendation: null, endsAt: null },
      { id: "q2", chainId: "documentation", tier: 1, title: "Docs 4", description: "desc", track: "documentation", progress: 4, target: 4, completed: true, rewardXp: 0, reward: { id: "r2", name: "Quill", rarity: "common", icon: "🪶", description: "desc" }, recommendation: null, endsAt: null },
    ],
    questLog: {
      completed: [],
      renown: { points: 0, rank: "Initiate", nextRank: "Wayfarer", nextRankPoints: 10 },
    },
    characterClass: null,
    earnedTitle: "Contributor",
    preference: { isAiEngineer: false, aiToolUsage: "unspecified", mageActive: false, mageQuiz: null, magePath: null, editable: true },
    mastery: [],
    warnings: [],
    storage: null,
    ...overrides,
  };
}

describe("deriveRelicVault", () => {
  it("counts completed quests as opened chests and unlocks the quest hoard chest", () => {
    const vault = deriveRelicVault(makeView());
    expect(vault.chestsOpened).toBe(1);
    expect(vault.chestsTotal).toBe(2);
    expect(vault.items.find((i) => i.id === "quest-hoard-chest")?.unlocked).toBe(true);
    expect(vault.items.find((i) => i.id === "iron-merge-blade")?.unlocked).toBe(false);
  });

  it("unlocks relics matching achievements, Rank S, Mage, and Monarchs", () => {
    const vault = deriveRelicVault(
      makeView({
        rank: "S",
        achievements: [
          { id: "merge-initiate", name: "Merge Initiate", description: "", track: "engineering", unlocked: true, unlockedAt: "2026-01-01T00:00:00Z", progress: 1, target: 1, evidence: [], missingEvidence: 0 },
          { id: "history-epic", name: "Epic Chronicle", description: "", track: "general", unlocked: true, unlockedAt: "2026-02-01T00:00:00Z", progress: 75, target: 75, evidence: [], missingEvidence: 0 },
        ],
        preference: {
          isAiEngineer: true,
          aiToolUsage: "frequent",
          mageActive: true,
          mageQuiz: null,
          magePath: { id: "orchestrator", name: "Orchestrator", summary: "", explanation: "", classifierVersion: "v1", selfReported: true },
          editable: true,
        },
        mastery: [
          {
            id: "backend",
            title: "Shadow Monarch",
            track: "engineering",
            rankGate: { required: "S", met: true },
            contributionGate: { required: 20, current: 20, remaining: 0 },
            monthGate: { required: 3, current: 3, remaining: 0 },
            unlockedAt: "2026-03-01T00:00:00Z",
            evidence: [],
            unlinked: 0,
          },
        ],
      }),
    );

    expect(vault.items.find((i) => i.id === "iron-merge-blade")?.unlocked).toBe(true);
    expect(vault.items.find((i) => i.id === "hourglass-of-ages")?.sourceLabel).toBe("Epic Chronicle");
    expect(vault.items.find((i) => i.id === "arcane-grimoire")?.unlocked).toBe(true);
    expect(vault.items.find((i) => i.id === "sovereign-rank-signet")?.unlocked).toBe(true);
    expect(vault.items.find((i) => i.id === "monarch-diadem")?.sourceLabel).toBe("Shadow Monarch");
    expect(vault.byRarity.mythic.unlocked).toBe(2);
  });

  it("omits global-only Wayfarer Astrolabe in repository scope", () => {
    const globalVault = deriveRelicVault(makeView({ scope: { kind: "global" } }));
    const repoVault = deriveRelicVault(makeView({ scope: { kind: "repository", repositoryId: "owner/alpha" } }));
    expect(globalVault.items.some((i) => i.id === "wayfarer-astrolabe")).toBe(true);
    expect(repoVault.items.some((i) => i.id === "wayfarer-astrolabe")).toBe(false);
  });

  it("keeps chestsOpened <= chestsTotal when questLog.completed exceeds active quests", () => {
    const reward = { id: "r1", name: "Forge Hammer", rarity: "common" as const, icon: "🔨", description: "desc" };
    const completed = [1, 2, 3, 4].map((tier) => ({
      id: `quest-engineering-${tier}`,
      chainId: "engineering",
      tier,
      title: `Forge ${tier}`,
      description: "desc",
      track: "engineering" as const,
      target: tier,
      completedAt: `2026-0${tier}-01T00:00:00.000Z`,
      levelAtCompletion: tier,
      reward,
      evidence: [],
      missingEvidence: 0,
    }));
    const bounty = {
      id: "bounty-2026-11",
      chainId: "bounty",
      tier: 1,
      title: "Monthly bounty: Nov 2026",
      description: "desc",
      track: "general" as const,
      target: 3,
      completedAt: "2026-11-10T00:00:00.000Z",
      levelAtCompletion: 4,
      reward,
      evidence: [],
      missingEvidence: 0,
    };

    const vault = deriveRelicVault(
      makeView({
        quests: [
          { id: "bounty-2026-11", chainId: "bounty", tier: 1, title: "Monthly bounty: Nov 2026", description: "desc", track: "general", progress: 3, target: 3, completed: true, rewardXp: 0, reward, recommendation: null, endsAt: null },
          { id: "quest-engineering-5", chainId: "engineering", tier: 5, title: "Forge 5", description: "desc", track: "engineering", progress: 4, target: 5, completed: false, rewardXp: 0, reward, recommendation: null, endsAt: null },
          { id: "quest-docs-1", chainId: "documentation", tier: 1, title: "Docs 1", description: "desc", track: "documentation", progress: 0, target: 1, completed: false, rewardXp: 0, reward, recommendation: null, endsAt: null },
        ],
        questLog: {
          completed: [...completed, bounty],
          renown: { points: 50, rank: "Wayfarer", nextRank: null, nextRankPoints: null },
        },
      }),
    );

    expect(vault.chestsOpened).toBe(5);
    expect(vault.chestsTotal).toBe(7);
    expect(vault.chestsOpened).toBeLessThanOrEqual(vault.chestsTotal);
  });
});
