import "server-only";

export const GITHUB_API_BASE = "https://api.github.com";
export const GITHUB_USER_AGENT = "RepoQuest/0.1 (+https://github.com)";

/** Headers every GitHub REST request carries; without a token the request is anonymous. */
export function githubApiHeaders(token: string | null): Record<string, string> {
  return {
    accept: "application/vnd.github+json",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    "x-github-api-version": "2022-11-28",
    "user-agent": GITHUB_USER_AGENT,
  };
}
