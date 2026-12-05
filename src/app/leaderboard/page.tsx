import type { Metadata } from "next";
import Link from "next/link";
import { LeaderboardPage } from "@/components/LeaderboardPage";
import { dashboardScopeQuerySchema } from "@/lib/contracts";
import { scopeQuery } from "@/lib/client/scope";

export const metadata: Metadata = {
  title: "Leaderboard — RepoQuest",
  description: "Contributor rankings for a tracked repository, from CollectOSS data.",
};

const first = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

export default async function Leaderboard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const parsed = dashboardScopeQuerySchema.safeParse(first(sp.repository) ? { repository: first(sp.repository) } : {});
  const scope = parsed.success ? parsed.data : ({ kind: "global" } as const);
  const q = scopeQuery(scope);
  return (
    <div className="shell about">
      <header className="topbar">
        <Link className="brand" href={`/${q}`}>Repo<span>Quest</span></Link>
        <nav aria-label="Leaderboard links" className="open">
          <Link href={`/quests${q}`}>Quest log</Link>
          <Link href={`/about${q}`}>Guide</Link>
        </nav>
        <Link className="btn" href={`/${q}`}>Back to dashboard</Link>
      </header>
      <main id="main" tabIndex={-1}>
        <section className="about-hero">
          <h1>Leaderboard</h1>
          <p className="lede">Every contributor to a tracked repository, ranked by commits, pull requests, issues and comments as collected by your CollectOSS instance. Your character is highlighted.</p>
        </section>
        {!parsed.success && <div className="banner warn"><strong>Unrecognised repository in the link.</strong> Showing your first tracked repository instead.</div>}
        <LeaderboardPage initialRepository={scope.kind === "repository" ? scope.repositoryId : null} />
      </main>
    </div>
  );
}
