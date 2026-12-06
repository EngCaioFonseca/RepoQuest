import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

type Install = {
  repository: typeof import("./repository");
  dashboard: typeof import("./dashboard");
  database: typeof import("./db")["database"];
};

async function freshInstall(): Promise<Install> {
  vi.resetModules();
  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), "repoquest-repository-test-")), "repoquest.db");
  delete process.env.REPOQUEST_DB_PATH;
  delete process.env.CLOUD_SAVE;
  const repository = await import("./repository");
  const dashboard = await import("./dashboard");
  const db = await import("./db");
  return { repository, dashboard, database: db.database };
}

afterEach(() => {
  vi.restoreAllMocks();
});

/** Inserts an evidence row with the raw column values given, bypassing the typed API. */
function insertEvidenceRow(database: Install["database"], row: { id: string; kind: string; track: string; state: string }): void {
  database().prepare(`
    INSERT INTO evidence (id, username, actor_login, actor_id, repository_id, kind, track, title, url, occurred_at, state, reason, imported_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    row.id,
    "engcaiofonseca",
    "engcaiofonseca",
    1,
    "chaoss/8Knot",
    row.kind,
    row.track,
    row.id,
    `https://github.com/chaoss/8Knot/pull/${row.id}`,
    "2024-01-01T00:00:00Z",
    row.state,
    "test",
    "2024-01-01T00:00:00Z",
  );
}

describe("readEvidence", () => {
  it("skips rows with an unknown kind, track or state instead of throwing", async () => {
    const { repository, database } = await freshInstall();
    insertEvidenceRow(database, { id: "good", kind: "pull_request", track: "engineering", state: "merged" });
    insertEvidenceRow(database, { id: "bad-kind", kind: "commit", track: "engineering", state: "merged" });
    insertEvidenceRow(database, { id: "bad-track", kind: "pull_request", track: "quantum", state: "merged" });
    insertEvidenceRow(database, { id: "bad-state", kind: "pull_request", track: "engineering", state: "draft" });
    expect(repository.readEvidence("engcaiofonseca").map((item) => item.id)).toEqual(["good"]);
  });

  it("keeps building dashboards when the database holds an invalid evidence row", async () => {
    const { repository, dashboard, database } = await freshInstall();
    insertEvidenceRow(database, { id: "good", kind: "pull_request", track: "engineering", state: "merged" });
    insertEvidenceRow(database, { id: "bad-track", kind: "pull_request", track: "quantum", state: "merged" });
    repository.upsertSyncState("engcaiofonseca", null, [], []);
    const snapshot = await dashboard.buildDashboardSnapshot();
    expect(snapshot.evidence.map((item) => item.id)).toEqual(["good"]);
    expect(snapshot.progression.totalXp).toBe(120);
  });
});
