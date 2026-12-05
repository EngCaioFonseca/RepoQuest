import "server-only";
import type { Leaderboard } from "@/lib/contracts";
import { assembleLeaderboard, idsToResolve, rankContributors } from "@/lib/domain/leaderboard";
import { fetchContributorTallies } from "./collectoss";
import { nowIso } from "./db";
import { readGithubIdForLogin, resolveGithubIdentities } from "./github-users";
import { readSyncState } from "./repository";
import { resolveTrackedScope, trackedRepositoriesOf } from "./scope";

export const LEADERBOARD_SIZE = 25;

/** Ranks every contributor of a tracked repository from CollectOSS data and highlights the active contributor. */
export async function buildRepositoryLeaderboard(repository: string): Promise<Leaderboard> {
  const sync = readSyncState();
  const scope = resolveTrackedScope({ kind: "repository", repositoryId: repository }, trackedRepositoriesOf(sync.selectedRepositories));
  const repositoryId = scope.kind === "repository" ? scope.repositoryId : repository;

  const ranked = rankContributors(await fetchContributorTallies(repositoryId));
  const youLogin = sync.username?.toLowerCase() ?? null;
  const youGithubId = youLogin ? readGithubIdForLogin(youLogin) : null;
  const { identities, unresolved } = await resolveGithubIdentities(idsToResolve(ranked, LEADERBOARD_SIZE, youGithubId));

  const warnings: string[] = [];
  if (unresolved > 0) {
    warnings.push(`${unresolved} contributor name${unresolved === 1 ? "" : "s"} could not be resolved from GitHub yet (rate limit or network). Refresh later to fill them in.`);
  }
  return assembleLeaderboard({
    repositoryId,
    generatedAt: nowIso(),
    ranked,
    identities,
    you: { githubId: youGithubId, login: youLogin },
    limit: LEADERBOARD_SIZE,
    warnings,
  });
}
