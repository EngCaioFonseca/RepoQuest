import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

async function loadGithub() {
  vi.resetModules();
  return await import("./github");
}

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { "content-type": "application/json", ...(init.headers ?? {}) },
  });
}

describe("github client error classification", () => {
  const originalToken = process.env.GITHUB_TOKEN;

  beforeEach(() => {
    process.env.GITHUB_TOKEN = "test-token";
  });

  afterEach(() => {
    if (originalToken === undefined) {
      delete process.env.GITHUB_TOKEN;
    } else {
      process.env.GITHUB_TOKEN = originalToken;
    }
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("throws GitHubSyncError(provider_error) when GITHUB_TOKEN is missing", async () => {
    delete process.env.GITHUB_TOKEN;
    const { getUser, GitHubSyncError } = await loadGithub();
    await expect(getUser("octocat")).rejects.toMatchObject({
      failureReason: "provider_error",
      message: "Live sync is unavailable because GITHUB_TOKEN is not configured.",
    });
    await expect(getUser("octocat")).rejects.toBeInstanceOf(GitHubSyncError);
  });

  it("throws GitHubSyncError(network_error) when fetch rejects", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ECONNRESET")));
    const { getRepository, GitHubSyncError } = await loadGithub();
    await expect(getRepository("chaoss", "CollectOSS")).rejects.toSatisfy((error: unknown) => (
      error instanceof GitHubSyncError && error.failureReason === "network_error"
    ));
  });

  it("throws GitHubSyncError(provider_error) on non-JSON or garbled 200 response body", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>bad gateway</html>", {
      status: 200,
      headers: { "content-type": "text/html" },
    })));
    const { getRepository, GitHubSyncError } = await loadGithub();
    await expect(getRepository("chaoss", "CollectOSS")).rejects.toSatisfy((error: unknown) => (
      error instanceof GitHubSyncError
      && error.failureReason === "provider_error"
      && error.message === "GitHub returned an invalid JSON response."
    ));
  });

  it("classifies 429 responses as rate_limited with retryAt", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T10:00:00.000Z"));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(
      { message: "Too many requests" },
      { status: 429, headers: { "retry-after": "120" } },
    )));
    const { getRepository, GitHubSyncError } = await loadGithub();
    await expect(getRepository("chaoss", "CollectOSS")).rejects.toSatisfy((error: unknown) => (
      error instanceof GitHubSyncError
      && error.failureReason === "rate_limited"
      && error.message === "GitHub API rate limit reached."
      && error.retryAt === "2026-01-01T10:02:00.000Z"
    ));
  });

  it("classifies 403 with retry-after as secondary rate_limited", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T10:00:00.000Z"));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(
      { message: "You have exceeded a secondary rate limit" },
      { status: 403, headers: { "retry-after": "90" } },
    )));
    const { getRepository, GitHubSyncError } = await loadGithub();
    await expect(getRepository("chaoss", "CollectOSS")).rejects.toSatisfy((error: unknown) => (
      error instanceof GitHubSyncError
      && error.failureReason === "rate_limited"
      && error.message === "GitHub secondary rate limit reached."
      && error.retryAt === "2026-01-01T10:01:30.000Z"
    ));
  });

  it("classifies 403 with x-ratelimit-remaining: 0 as rate_limited", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(
      { message: "API rate limit exceeded" },
      { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "2000000000" } },
    )));
    const { getRepository, GitHubSyncError } = await loadGithub();
    await expect(getRepository("chaoss", "CollectOSS")).rejects.toSatisfy((error: unknown) => (
      error instanceof GitHubSyncError
      && error.failureReason === "rate_limited"
      && error.message === "GitHub API rate limit reached."
      && error.retryAt === new Date(2000000000 * 1000).toISOString()
    ));
  });

  it("classifies header-less 403 secondary rate limits from response body with a fallback retryAt", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T10:00:00.000Z"));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(
      { message: "You have exceeded a secondary rate limit. Please wait a few minutes before you try again." },
      { status: 403 },
    )));
    const { getRepository, GitHubSyncError } = await loadGithub();
    await expect(getRepository("chaoss", "CollectOSS")).rejects.toSatisfy((error: unknown) => (
      error instanceof GitHubSyncError
      && error.failureReason === "rate_limited"
      && error.message === "GitHub secondary rate limit reached."
      && error.retryAt === "2026-01-01T10:01:00.000Z"
    ));
  });

  it("classifies 403 without rate-limit headers or message as permission_denied even on non-JSON body", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("Forbidden", { status: 403 })));
    const { getRepository, GitHubSyncError } = await loadGithub();
    await expect(getRepository("chaoss", "CollectOSS")).rejects.toSatisfy((error: unknown) => (
      error instanceof GitHubSyncError
      && error.failureReason === "permission_denied"
      && error.message === "Repository access denied or not found."
    ));
  });

  it("classifies 401 as authentication failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ message: "Bad credentials" }, { status: 401 })));
    const { getUser, GitHubSyncError } = await loadGithub();
    await expect(getUser("octocat")).rejects.toSatisfy((error: unknown) => (
      error instanceof GitHubSyncError
      && error.failureReason === "permission_denied"
      && error.message === "GitHub authentication failed."
    ));
  });

  it("distinguishes user 404 from repository 404", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ message: "Not Found" }, { status: 404 })));
    const { getUser, getRepository, GitHubSyncError } = await loadGithub();

    await expect(getUser("no-such-user")).rejects.toSatisfy((error: unknown) => (
      error instanceof GitHubSyncError
      && error.failureReason === "permission_denied"
      && error.message === "GitHub user not found."
    ));

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ message: "Not Found" }, { status: 404 })));
    await expect(getRepository("chaoss", "no-such-repo")).rejects.toSatisfy((error: unknown) => (
      error instanceof GitHubSyncError
      && error.failureReason === "permission_denied"
      && error.message === "Repository access denied or not found."
    ));
  });

  it("classifies 5xx and other 4xx responses as provider_error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ message: "Server error" }, { status: 502 })));
    const { getRepository, GitHubSyncError } = await loadGithub();
    await expect(getRepository("chaoss", "CollectOSS")).rejects.toSatisfy((error: unknown) => (
      error instanceof GitHubSyncError
      && error.failureReason === "provider_error"
      && error.message === "GitHub provider error."
    ));

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ message: "Unprocessable" }, { status: 422 })));
    await expect(getRepository("chaoss", "CollectOSS")).rejects.toSatisfy((error: unknown) => (
      error instanceof GitHubSyncError
      && error.failureReason === "provider_error"
      && error.message === "GitHub request failed."
    ));
  });

  it("parses valid JSON and pagination nextPage from Link header", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(
      [{ id: 1, number: 1, title: "PR", html_url: "https://github.com/chaoss/CollectOSS/pull/1", state: "closed", merged_at: null, updated_at: "2026-01-01T00:00:00Z", user: null }],
      { headers: { link: '<https://api.github.com/repos/chaoss/CollectOSS/pulls?page=3>; rel="next"' } },
    )));
    const { listPullPage } = await loadGithub();
    const result = await listPullPage("chaoss", "CollectOSS", 2);
    expect(result.data).toHaveLength(1);
    expect(result.nextPage).toBe(3);
  });
});
