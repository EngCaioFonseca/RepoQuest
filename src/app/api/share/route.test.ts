import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

async function loadRoute() {
  vi.resetModules();
  const tempDir = mkdtempSync(join(tmpdir(), "repoquest-share-route-test-"));
  process.env.DATABASE_PATH = join(tempDir, "route.sqlite");
  delete process.env.REPOQUEST_DB_PATH;
  delete process.env.CLOUD_SAVE;
  return await import("./route");
}

describe("share route", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("rejects untrusted host and cross-origin requests with 403", async () => {
    const { GET } = await loadRoute();
    const badHost = await GET(new Request("http://attacker.test:3111/api/share", {
      headers: { host: "attacker.test:3111" },
    }));
    expect(badHost.status).toBe(403);
    const badHostBody = await badHost.json() as { error: { code: string; message: string } };
    expect(badHostBody.error.code).toBe("forbidden_host");

    const badOrigin = await GET(new Request("http://localhost:3111/api/share", {
      headers: { host: "localhost:3111", origin: "http://evil.example" },
    }));
    expect(badOrigin.status).toBe(403);
    const badOriginBody = await badOrigin.json() as { error: { code: string } };
    expect(badOriginBody.error.code).toBe("forbidden_origin");
  });

  it("returns share SVG for a trusted local host", async () => {
    const { GET } = await loadRoute();
    const response = await GET(new Request("http://localhost:3111/api/share", {
      headers: { host: "localhost:3111" },
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    const svg = await response.text();
    expect(svg).toContain("<svg");
  });
});
