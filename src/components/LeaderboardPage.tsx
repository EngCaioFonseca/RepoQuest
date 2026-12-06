"use client";
import { useEffect, useState } from "react";
import type { Leaderboard, LeaderboardEntry } from "@/lib/contracts";
import { fetchDashboard, fetchLeaderboard } from "@/lib/client/api";
import { formatDate, formatXp, percent } from "@/lib/client/format";
import { scopeQuery } from "@/lib/client/scope";
import { ApiError } from "@/lib/client/types";
import { Empty } from "./Primitives";

const AVATAR_ORIGIN = "https://avatars.githubusercontent.com/";

const PARTS = [
  ["commits", "Commits", "commits"],
  ["pullRequests", "Pull requests", "prs"],
  ["issues", "Issues", "issues"],
  ["comments", "Comments", "comments"],
] as const;

function displayName(entry: LeaderboardEntry): string {
  if (entry.login) return entry.login;
  return entry.githubId === null ? "Non-GitHub contributor" : `GitHub user #${entry.githubId}`;
}

function avatarFor(entry: LeaderboardEntry): string | null {
  if (entry.avatarUrl?.startsWith(AVATAR_ORIGIN)) return entry.avatarUrl;
  return entry.githubId === null ? null : `${AVATAR_ORIGIN}u/${entry.githubId}?s=80`;
}

function ContributorCard({ entry, leaderTotal }: { entry: LeaderboardEntry; leaderTotal: number }) {
  const avatar = avatarFor(entry);
  const name = displayName(entry);
  return (
    <li className={`lb-card${entry.isYou ? " you" : ""}${entry.position <= 3 ? ` podium-${entry.position}` : ""}`}>
      <header className="lb-head">
        {avatar ? <img className="lb-avatar" src={avatar} alt="" width={40} height={40} loading="lazy" /> : <span className="lb-avatar" aria-hidden="true" />}
        <div className="lb-who">
          <h3>{entry.login ? <a href={`https://github.com/${encodeURIComponent(entry.login)}`} target="_blank" rel="noopener noreferrer">{name}</a> : name}</h3>
          {entry.isYou && <span className="lb-you">You</span>}
        </div>
        <span className="lb-pos" aria-label={`Position ${entry.position}`}>#{entry.position}</span>
      </header>
      <p className="lb-total"><strong>{formatXp(entry.total)}</strong> contributions</p>
      <div className="lb-bar" role="img" aria-label={`${percent(entry.total, leaderTotal)}% of the leader's total`} style={{ width: `${Math.max(4, percent(entry.total, leaderTotal))}%` }}>
        {PARTS.map(([key, , tone]) => entry[key] > 0 && <span key={key} className={`lb-${tone}`} style={{ flexGrow: entry[key] }} />)}
      </div>
      <dl className="lb-stats">
        {PARTS.map(([key, label, tone]) => (
          <div key={key}><dt><span className={`lb-dot lb-${tone}`} aria-hidden="true" />{label}</dt><dd>{formatXp(entry[key])}</dd></div>
        ))}
      </dl>
    </li>
  );
}

/** Repository leaderboard from CollectOSS. Loading it may look up and cache contributor names; it never imports evidence. */
export function LeaderboardPage({ initialRepository }: { initialRepository: string | null }) {
  const [tracked, setTracked] = useState<string[] | null>(null);
  const [repository, setRepository] = useState<string | null>(initialRepository);
  const [board, setBoard] = useState<Leaderboard | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let live = true;
    fetchDashboard().then((view) => {
      if (!live) return;
      setTracked(view.trackedRepositories);
      setRepository((current) => view.trackedRepositories.find((r) => r.toLowerCase() === current?.toLowerCase()) ?? view.trackedRepositories[0] ?? null);
    }, (e: unknown) => live && setError(e instanceof ApiError ? e : new ApiError("Unknown error", 0)));
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!repository || !tracked) return;
    let live = true;
    setLoading(true); setError(null);
    window.history.replaceState(null, "", `/leaderboard${scopeQuery({ kind: "repository", repositoryId: repository })}`);
    fetchLeaderboard(repository).then(
      (b) => { if (live) { setBoard(b); setLoading(false); } },
      (e: unknown) => { if (live) { setBoard(null); setError(e instanceof ApiError ? e : new ApiError("Unknown error", 0)); setLoading(false); } },
    );
    return () => { live = false; };
  }, [repository, tracked, nonce]);

  if (!tracked) {
    return error
      ? <div className="banner error" role="alert"><strong>The leaderboard is unavailable.</strong> {error.message}</div>
      : <div className="banner info" role="status"><span className="spinner" aria-hidden="true" /> Loading tracked repositories…</div>;
  }
  if (tracked.length === 0) return <Empty title="No tracked repositories" body="Sync at least one repository from the dashboard first." />;

  const leaderTotal = board?.entries[0]?.total ?? 0;
  return (
    <>
      <section className="lb-controls" aria-label="Leaderboard repository">
        <label htmlFor="lb-repo">Repository</label>
        <select id="lb-repo" value={repository ?? ""} onChange={(e) => setRepository(e.target.value)}>
          {tracked.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <button type="button" className="btn" onClick={() => setNonce((n) => n + 1)} disabled={loading} aria-busy={loading}>{loading ? "Loading…" : "Refresh"}</button>
      </section>
      {error && (
        <div className="banner error" role="alert">
          <strong>{error.code === "collectoss_not_configured" ? "CollectOSS is not configured." : "The leaderboard is unavailable."}</strong> {error.message}
          {error.code === "collectoss_not_configured" && <p className="small">Set <code>COLLECTOSS_API_URL</code> (and <code>COLLECTOSS_API_TOKEN</code> if your instance requires one) on the server and reload. See the README.</p>}
        </div>
      )}
      {loading && !board && <div className="banner info" role="status"><span className="spinner" aria-hidden="true" /> Reading contributor stats from CollectOSS…</div>}
      {board && (
        <>
          <div className="banner live">
            <strong>COLLECTOSS DATA</strong> — {board.contributorCount} contributor{board.contributorCount === 1 ? "" : "s"} in {board.repositoryId}, showing the top {board.entries.length}. Read {formatDate(board.generatedAt)}.
          </div>
          {board.warnings.length > 0 && <div className="banner warn"><ul>{board.warnings.map((w) => <li key={w}>{w}</li>)}</ul></div>}
          {board.entries.length === 0
            ? <Empty title="No contributors yet" body="CollectOSS has not collected any contributions for this repository yet." />
            : <ol className="lb-grid">{board.entries.map((entry) => <ContributorCard key={`${entry.position}`} entry={entry} leaderTotal={leaderTotal} />)}</ol>}
          {board.you && (
            <>
              <h2 className="lb-you-h">Your position</h2>
              <ol className="lb-grid"><ContributorCard entry={board.you} leaderTotal={leaderTotal} /></ol>
            </>
          )}
        </>
      )}
    </>
  );
}
