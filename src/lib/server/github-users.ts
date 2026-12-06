import "server-only";
import { z } from "zod";
import type { GithubIdentity } from "@/lib/domain/leaderboard";
import { database, nowIso } from "./db";
import { GITHUB_API_BASE, githubApiHeaders } from "./github-api";

const GITHUB_USER_TIMEOUT_MS = 10_000;

const UPSERT_GITHUB_USER_SQL = `
  INSERT INTO github_users (id, login, avatar_url, resolved_at)
  VALUES (?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    login = excluded.login,
    avatar_url = excluded.avatar_url,
    resolved_at = excluded.resolved_at
`;

type GithubUserRow = { id: number; login: string; avatar_url: string | null };

const githubUserSchema = z.object({ id: z.number().int(), login: z.string().min(1), avatar_url: z.string().nullable().optional() });

function toIdentity(row: GithubUserRow): GithubIdentity {
  return { login: row.login.toLowerCase(), avatarUrl: row.avatar_url ?? null };
}

/** Logins already known locally: the resolved-login cache, then imported evidence actors. */
function readKnownIdentities(ids: number[]): Map<number, GithubIdentity> {
  const known = new Map<number, GithubIdentity>();
  if (ids.length === 0) return known;
  const placeholders = ids.map(() => "?").join(", ");
  const cached = database().prepare(`SELECT id, login, avatar_url FROM github_users WHERE id IN (${placeholders})`).all(...ids) as GithubUserRow[];
  for (const row of cached) known.set(Number(row.id), toIdentity(row));
  const actors = database().prepare(`SELECT DISTINCT actor_id AS id, actor_login AS login, NULL AS avatar_url FROM evidence WHERE actor_id IN (${placeholders})`).all(...ids) as GithubUserRow[];
  for (const row of actors) if (!known.has(Number(row.id))) known.set(Number(row.id), toIdentity(row));
  return known;
}

/** Numeric GitHub id of a synced contributor, from their imported evidence. */
export function readGithubIdForLogin(login: string): number | null {
  const row = database().prepare("SELECT actor_id FROM evidence WHERE lower(actor_login) = ? LIMIT 1").get(login.toLowerCase()) as { actor_id: number } | undefined;
  return row ? Number(row.actor_id) : null;
}

type Lookup = { kind: "found"; identity: GithubIdentity } | { kind: "missing" } | { kind: "stop" };

async function fetchGithubUser(id: number, token: string | null): Promise<Lookup> {
  let response: Response;
  try {
    response = await fetch(`${GITHUB_API_BASE}/user/${id}`, { headers: githubApiHeaders(token), signal: AbortSignal.timeout(GITHUB_USER_TIMEOUT_MS) });
  } catch {
    return { kind: "stop" };
  }
  if (response.status === 404) return { kind: "missing" };
  if (!response.ok) return { kind: "stop" };
  const parsed = githubUserSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) return { kind: "missing" };
  return { kind: "found", identity: { login: parsed.data.login.toLowerCase(), avatarUrl: parsed.data.avatar_url ?? null } };
}

/**
 * Resolves numeric GitHub ids to logins, local knowledge first. Ids still unknown are looked up on
 * GitHub one at a time and cached; a rate limit or network failure stops lookups without failing.
 */
export async function resolveGithubIdentities(ids: number[]): Promise<{ identities: Map<number, GithubIdentity>; unresolved: number }> {
  const identities = readKnownIdentities(ids);
  const token = process.env.GITHUB_TOKEN?.trim() || null;
  const upsert = database().prepare(UPSERT_GITHUB_USER_SQL);
  let unresolved = 0;
  let stopped = false;
  for (const id of ids) {
    if (identities.has(id)) continue;
    const lookup: Lookup = stopped ? { kind: "stop" } : await fetchGithubUser(id, token);
    if (lookup.kind === "found") {
      identities.set(id, lookup.identity);
      upsert.run(id, lookup.identity.login, lookup.identity.avatarUrl, nowIso());
      continue;
    }
    if (lookup.kind === "stop") stopped = true;
    unresolved += 1;
  }
  return { identities, unresolved };
}
