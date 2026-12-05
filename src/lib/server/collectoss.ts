import "server-only";
import { z } from "zod";
import type { ContributorTally } from "@/lib/domain/leaderboard";
import { KnownApiError } from "./api-error";
import { GITHUB_USER_AGENT } from "./github-api";

const COLLECTOSS_TIMEOUT_MS = 20_000;
const API_PATH = "/api/unstable";

export class CollectossError extends KnownApiError {}

/** CollectOSS returns pandas-built JSON, so counts may arrive as numbers, numeric strings or null. */
const count = z.union([z.number(), z.string(), z.null()]).transform((value) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
});

const repoLookupSchema = z.array(z.object({ repo_id: z.union([z.number(), z.string()]) }).loose());

const contributorRowSchema = z.object({
  user_id: z.string().nullable(),
  commits: count,
  pull_requests: count,
  issues: count,
  commit_comments: count,
  issue_comments: count,
  pull_request_comments: count,
}).loose();

/** Base of the CollectOSS REST API, e.g. https://collectoss.example.org/api/unstable; null when not configured. */
export function collectossApiBase(): string | null {
  const raw = process.env.COLLECTOSS_API_URL?.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const path = url.pathname.replace(/\/+$/, "");
  return `${url.origin}${path.endsWith(API_PATH) ? path : `${path}${API_PATH}`}`;
}

async function getJson(base: string, path: string): Promise<unknown> {
  const token = process.env.COLLECTOSS_API_TOKEN?.trim();
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      headers: {
        accept: "application/json",
        "user-agent": GITHUB_USER_AGENT,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(COLLECTOSS_TIMEOUT_MS),
    });
  } catch {
    throw new CollectossError("collectoss_unavailable", "The CollectOSS instance could not be reached.", 503);
  }
  if (response.status === 401 || response.status === 403) {
    throw new CollectossError("collectoss_unauthorized", "The CollectOSS instance refused the request. Check COLLECTOSS_API_TOKEN.", 502);
  }
  if (!response.ok) {
    throw new CollectossError("collectoss_unavailable", `The CollectOSS instance answered HTTP ${response.status}.`, 502);
  }
  try {
    return await response.json();
  } catch {
    throw new CollectossError("collectoss_unavailable", "The CollectOSS instance returned a response that is not JSON.", 502);
  }
}

function parseOrFail<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new CollectossError("collectoss_unavailable", "The CollectOSS instance returned an unexpected response shape.", 502);
  return parsed.data;
}

/** Per-contributor counts for one `owner/name` repository collected by the configured CollectOSS instance. */
export async function fetchContributorTallies(repositoryId: string): Promise<ContributorTally[]> {
  const base = collectossApiBase();
  if (!base) {
    throw new CollectossError("collectoss_not_configured", "No CollectOSS instance is configured. Set COLLECTOSS_API_URL on the server.", 503);
  }
  const [owner, name] = repositoryId.split("/");
  const matches = parseOrFail(repoLookupSchema, await getJson(base, `/owner/${encodeURIComponent(owner)}/repo/${encodeURIComponent(name)}`));
  if (matches.length === 0) {
    throw new CollectossError("repository_not_collected", `${repositoryId} is not collected by the configured CollectOSS instance.`, 404);
  }
  const repoId = encodeURIComponent(String(matches[0].repo_id));
  const rows = parseOrFail(z.array(contributorRowSchema), await getJson(base, `/repos/${repoId}/contributors`));
  return rows
    .filter((row): row is typeof row & { user_id: string } => row.user_id !== null)
    .map((row) => ({
      contributorId: row.user_id,
      commits: row.commits,
      pullRequests: row.pull_requests,
      issues: row.issues,
      comments: row.commit_comments + row.issue_comments + row.pull_request_comments,
    }));
}
