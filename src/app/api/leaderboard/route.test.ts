import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const COLLECTOSS = "https://collectoss.test/api/unstable";
/** CollectOSS GitHub contributor UUID: platform byte 01, then the GitHub user id in 4 big-endian bytes. */
const uuid = (id: number) => {
  const hex = `01${id.toString(16).padStart(8, "0")}${"0".repeat(22)}`;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const post = (body: unknown) => new Request("http://localhost:3111/api/leaderboard", {
  method: "POST",
  headers: { "content-type": "application/json", host: "localhost:3111" },
  body: JSON.stringify(body),
});

async function loadRoute(env: { collectoss?: string } = { collectoss: COLLECTOSS }) {
  vi.resetModules();
  const tempDir = mkdtempSync(join(tmpdir(), "repoquest-leaderboard-test-"));
  process.env.DATABASE_PATH = join(tempDir, "leaderboard.sqlite");
  delete process.env.REPOQUEST_DB_PATH;
  delete process.env.GITHUB_TOKEN;
  delete process.env.COLLECTOSS_API_TOKEN;
  if (env.collectoss) process.env.COLLECTOSS_API_URL = env.collectoss;
  else delete process.env.COLLECTOSS_API_URL;
  return await import("./route");
}

function stubProviders(options: { githubStatus?: number } = {}) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const url = String(input);
    calls.push(url);
    if (url === `${COLLECTOSS}/owner/chaoss/repo/8Knot`) return jsonResponse([{ repo_id: 25445, repo_group_id: 1, rg_name: "chaoss" }]);
    if (url === `${COLLECTOSS}/repos/25445/contributors`) {
      return jsonResponse([
        { user_id: uuid(20), commits: 3, pull_requests: 1, issues: 0, commit_comments: 0, issue_comments: 2, pull_request_comments: 0, total: 6, repo_id: 25445, repo_name: "8Knot" },
        { user_id: uuid(10), commits: "12", pull_requests: 4, issues: 1, commit_comments: 0, issue_comments: 0, pull_request_comments: null, total: 17, repo_id: 25445, repo_name: "8Knot" },
        { user_id: "00000000-0000-0000-0000-000000000000", commits: 0, pull_requests: 0, issues: 1, commit_comments: 0, issue_comments: 0, pull_request_comments: 0, total: 1, repo_id: 25445, repo_name: "8Knot" },
      ]);
    }
    const user = url.match(/^https:\/\/api\.github\.com\/user\/(\d+)$/);
    if (user) {
      if (options.githubStatus) return jsonResponse({ message: "rate limited" }, options.githubStatus);
      const id = Number(user[1]);
      return jsonResponse({ id, login: id === 10 ? "Alice" : "bob", avatar_url: `https://avatars.githubusercontent.com/u/${id}?v=4` });
    }
    return jsonResponse({ message: "not found" }, 404);
  }));
  return calls;
}

describe("leaderboard route", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("ranks CollectOSS contributors of a tracked repository and resolves their logins once", async () => {
    const { POST } = await loadRoute();
    const calls = stubProviders();
    const response = await POST(post({ repository: "CHAOSS/8knot" }));
    expect(response.status).toBe(200);
    const board = await response.json();
    expect(board).toMatchObject({ repositoryId: "chaoss/8Knot", source: "collectoss", contributorCount: 3, you: null, warnings: [] });
    expect(board.entries.map((entry: { position: number; login: string | null; total: number; comments: number }) => [entry.position, entry.login, entry.total])).toEqual([
      [1, "alice", 17],
      [2, "bob", 6],
      [3, null, 1],
    ]);
    expect(board.entries[1].comments).toBe(2);
    expect(calls.filter((url) => url.startsWith("https://api.github.com/user/"))).toHaveLength(2);

    await POST(post({ repository: "chaoss/8Knot" }));
    expect(calls.filter((url) => url.startsWith("https://api.github.com/user/"))).toHaveLength(2);
  });

  it("keeps the board when GitHub cannot resolve names, with a warning", async () => {
    const { POST } = await loadRoute();
    stubProviders({ githubStatus: 403 });
    const board = await (await POST(post({ repository: "chaoss/8Knot" }))).json();
    expect(board.entries.map((entry: { login: string | null }) => entry.login)).toEqual([null, null, null]);
    expect(board.warnings[0]).toMatch(/2 contributor names could not be resolved/);
  });

  it("returns 503 collectoss_not_configured without calling any provider", async () => {
    const { POST } = await loadRoute({});
    const calls = stubProviders();
    const response = await POST(post({ repository: "chaoss/8Knot" }));
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("collectoss_not_configured");
    expect(calls).toEqual([]);
  });

  it("returns 404 for untracked repositories and repositories CollectOSS has not collected", async () => {
    const { POST } = await loadRoute();
    const calls = stubProviders();
    const untracked = await POST(post({ repository: "octocat/hello" }));
    expect(untracked.status).toBe(404);
    expect((await untracked.json()).error.code).toBe("repository_not_tracked");
    expect(calls).toEqual([]);

    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse([])));
    const missing = await POST(post({ repository: "chaoss/CollectOSS" }));
    expect(missing.status).toBe(404);
    expect((await missing.json()).error.code).toBe("repository_not_collected");
  });

  it("falls back to a case-insensitive URL match when the owner lookup misses", async () => {
    const { POST } = await loadRoute();
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith(`${COLLECTOSS}/owner/`)) return jsonResponse([]);
      if (url === `${COLLECTOSS}/repos`) return jsonResponse([{ repo_id: 1, url: "github.com/chaoss/other" }, { repo_id: 78007, url: "github.com/CHAOSS/8knot" }]);
      if (url === `${COLLECTOSS}/repos/78007/contributors`) {
        return jsonResponse([{ user_id: uuid(10), commits: 1, pull_requests: 0, issues: 0, commit_comments: 0, issue_comments: 0, pull_request_comments: 0 }]);
      }
      return jsonResponse({ id: 10, login: "alice", avatar_url: null });
    }));
    const response = await POST(post({ repository: "chaoss/8Knot" }));
    expect(response.status).toBe(200);
    expect((await response.json()).entries[0]).toMatchObject({ login: "alice", total: 1 });
    expect(calls.slice(0, 3)).toEqual([`${COLLECTOSS}/owner/chaoss/repo/8Knot`, `${COLLECTOSS}/owner/chaoss/repo/8knot`, `${COLLECTOSS}/repos`]);
  });

  it("maps an unreachable or refusing CollectOSS instance to safe errors", async () => {
    const { POST } = await loadRoute();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("connect ECONNREFUSED"); }));
    const down = await POST(post({ repository: "chaoss/8Knot" }));
    expect(down.status).toBe(503);
    expect(JSON.stringify(await down.json())).not.toContain("ECONNREFUSED");

    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ error: "missing bearer token" }, 401)));
    const refused = await POST(post({ repository: "chaoss/8Knot" }));
    expect(refused.status).toBe(502);
    expect((await refused.json()).error.code).toBe("collectoss_unauthorized");
  });

  it("rejects invalid payloads and cross-origin requests", async () => {
    const { POST } = await loadRoute();
    expect((await POST(post({ repository: "https://github.com/chaoss/8Knot" }))).status).toBe(400);
    const crossOrigin = new Request("http://localhost:3111/api/leaderboard", {
      method: "POST",
      headers: { "content-type": "application/json", host: "localhost:3111", origin: "http://evil.example" },
      body: JSON.stringify({ repository: "chaoss/8Knot" }),
    });
    expect((await POST(crossOrigin)).status).toBe(403);
  });
});
