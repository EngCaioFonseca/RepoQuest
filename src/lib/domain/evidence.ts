import type { ContributionEvidence } from "@/lib/contracts";

/** Pull requests earn credit only when actually merged; the domain never trusts a producer to have filtered. */
export function isMergedPullRequest(item: ContributionEvidence): boolean {
  return item.kind === "pull_request" && item.state === "merged";
}
