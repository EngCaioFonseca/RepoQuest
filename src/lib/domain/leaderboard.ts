import type { Leaderboard, LeaderboardEntry } from "@/lib/contracts";

/** Per-contributor counts for one repository, as a contributor-metrics source reports them. */
export interface ContributorTally {
  /** Source contributor id (a CollectOSS contributor UUID). */
  contributorId: string;
  commits: number;
  pullRequests: number;
  issues: number;
  comments: number;
}

export interface GithubIdentity {
  login: string;
  avatarUrl: string | null;
}

const GITHUB_PLATFORM_ID = 1;

/**
 * CollectOSS builds GitHub contributor UUIDs as: byte 0 = platform (1 = GitHub),
 * bytes 1–4 = the numeric GitHub user id (big-endian). Anything else is not a GitHub identity.
 */
export function githubIdFromContributorId(contributorId: string): number | null {
  const hex = contributorId.replace(/-/g, "");
  if (!/^[0-9a-f]{32}$/i.test(hex)) return null;
  if (Number.parseInt(hex.slice(0, 2), 16) !== GITHUB_PLATFORM_ID) return null;
  const userId = Number.parseInt(hex.slice(2, 10), 16);
  return userId > 0 ? userId : null;
}

type RankedContributor = Omit<LeaderboardEntry, "login" | "avatarUrl" | "isYou">;

/** Merges duplicate ids and orders by total, then commits, then GitHub id, so equal input always ranks the same. */
export function rankContributors(tallies: ContributorTally[]): RankedContributor[] {
  const merged = new Map<string, ContributorTally>();
  for (const tally of tallies) {
    const key = tally.contributorId.toLowerCase();
    const previous = merged.get(key);
    merged.set(key, previous
      ? {
        contributorId: key,
        commits: previous.commits + tally.commits,
        pullRequests: previous.pullRequests + tally.pullRequests,
        issues: previous.issues + tally.issues,
        comments: previous.comments + tally.comments,
      }
      : { ...tally, contributorId: key });
  }
  return [...merged.values()]
    .map((tally) => ({
      githubId: githubIdFromContributorId(tally.contributorId),
      commits: tally.commits,
      pullRequests: tally.pullRequests,
      issues: tally.issues,
      comments: tally.comments,
      total: tally.commits + tally.pullRequests + tally.issues + tally.comments,
      contributorId: tally.contributorId,
    }))
    .filter((entry) => entry.total > 0)
    .sort((a, b) => b.total - a.total || b.commits - a.commits || (a.githubId ?? Infinity) - (b.githubId ?? Infinity) || a.contributorId.localeCompare(b.contributorId))
    .map(({ contributorId: _contributorId, ...entry }, index) => ({ ...entry, position: index + 1 }));
}

/** The ranked rows the caller must resolve identities for: the shown top `limit`, plus the active contributor. */
export function idsToResolve(ranked: RankedContributor[], limit: number, youGithubId: number | null): number[] {
  const ids = ranked.slice(0, limit).map((entry) => entry.githubId).filter((id): id is number => id !== null);
  if (youGithubId !== null && ranked.some((entry) => entry.githubId === youGithubId)) ids.push(youGithubId);
  return [...new Set(ids)];
}

export function assembleLeaderboard(input: {
  repositoryId: string;
  generatedAt: string;
  ranked: RankedContributor[];
  identities: Map<number, GithubIdentity>;
  you: { githubId: number | null; login: string | null };
  limit: number;
  warnings: string[];
}): Leaderboard {
  const youLogin = input.you.login?.toLowerCase() ?? null;
  const toEntry = (entry: RankedContributor): LeaderboardEntry => {
    const identity = entry.githubId === null ? undefined : input.identities.get(entry.githubId);
    const login = identity?.login ?? null;
    const isYou = (input.you.githubId !== null && entry.githubId === input.you.githubId)
      || (youLogin !== null && login?.toLowerCase() === youLogin);
    return { ...entry, login, avatarUrl: identity?.avatarUrl ?? null, isYou };
  };
  const all = input.ranked.map(toEntry);
  const entries = all.slice(0, input.limit);
  const you = entries.some((entry) => entry.isYou) ? null : all.find((entry) => entry.isYou) ?? null;
  return {
    repositoryId: input.repositoryId,
    source: "collectoss",
    generatedAt: input.generatedAt,
    contributorCount: all.length,
    entries,
    you,
    warnings: input.warnings,
  };
}
