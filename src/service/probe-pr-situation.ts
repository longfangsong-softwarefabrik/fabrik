import type { Config } from "../config.ts";
import { ghJson } from "../infra/gh.ts";
import { headCommittedAt } from "../infra/git.ts";
import { latestRun } from "../infra/gh.ts";
import { logger } from "../infra/log.ts";
import { scopedPath, type CodeRepo } from "../model/code-repo.ts";
import type { CiState, PrSituation, PrState } from "../model/pr-situation.ts";
import { branchName, type Work } from "../model/work.ts";
import { actionable } from "../model/feedback.ts";
import type { Feedback } from "../model/feedback.ts";
import { fetchFeedback } from "../review.ts";

const log = logger("probe");

/**
 * Probes the whole external reality of one work's own pull request in a single pass:
 * lifecycle state, takeover, CI, and pending feedback. Read-only — it changes no
 * state and marks nothing handled; what happens next is for the policy to decide.
 *
 * Returns undefined when the work has no pull request yet; the caller skips it.
 */
export async function probePrSituation(
  config: Config,
  repo: CodeRepo,
  work: Work,
  botLogin: string,
): Promise<PrSituation | undefined> {
  const pr = work.pr;
  if (pr === undefined) return undefined;

  const [state, ci, pendingFeedback] = await Promise.all([
    probeState(repo, pr),
    probeCi(config, repo, work, pr),
    probeFeedback(work, repo, pr, botLogin),
  ]);

  // Takeover only means something on an open pull request: the author of a merge
  // commit on a merged one is usually a human, and that is not a takeover.
  const takenOver = state === "open" ? await probeTakeover(repo, pr, botLogin) : false;

  return { pr, state, takenOver, ci, pendingFeedback };
}

/** One lifecycle fact. A failed read is UNKNOWN, never a guess at OPEN or CLOSED. */
async function probeState(repo: CodeRepo, pr: number): Promise<PrState> {
  try {
    const info = await ghJson<{ state: string }>(["pr", "view", String(pr), "-R", repo.upstream, "--json", "state"]);
    // Translate GitHub's vocabulary into ours at the boundary; anything else is not a state we know.
    if (info.state === "OPEN") return "open";
    if (info.state === "MERGED") return "merged";
    if (info.state === "CLOSED") return "closed";
    log.warn("unexpected pull request state", { pr, state: info.state });
    return "unknown";
  } catch (error) {
    log.warn("could not read the pull request", { pr, error: (error as Error).message.slice(0, 160) });
    return "unknown";
  }
}

/** A commit on our branch that the bot did not write means someone else is driving. Who it is only matters to the log. */
async function probeTakeover(repo: CodeRepo, pr: number, botLogin: string): Promise<boolean> {
  const commits = await ghJson<{ author: { login: string } | null }[]>(
    ["api", `repos/${repo.upstream}/pulls/${pr}/commits?per_page=100`],
  ).catch(() => [] as { author: { login: string } | null }[]);

  const foreign = commits.find((commit) => commit.author !== null && commit.author.login !== botLogin);
  if (foreign?.author !== undefined && foreign.author !== null) {
    log.info("human took over", { pr, by: foreign.author.login });
  }
  return foreign !== undefined;
}

/** The CI window is anchored at the worktree HEAD's committer date. No readable HEAD means no probe; we throw rather than model it. */
async function probeCi(config: Config, repo: CodeRepo, work: Work, pr: number): Promise<CiState> {
  const dir = scopedPath(config.paths.work, repo.upstream, String(work.issueNumber));
  const committedAt = await headCommittedAt(dir);
  if (committedAt === undefined) throw new Error(`worktree HEAD is unreadable at ${dir}`);

  const run = await latestRun(repo, branchName(work.issueNumber), committedAt);
  // detail is diagnostic text for the log only; it never crosses into the domain type.
  log.info("ci probed", { pr, state: run.state, detail: run.detail });
  return run.state;
}

/** Unhandled and actionable only; marking noise handled is an executor concern, not a fact. */
async function probeFeedback(work: Work, repo: CodeRepo, pr: number, botLogin: string): Promise<Feedback[]> {
  const handled = new Set(work.handledFeedbackIds);
  const fresh = (await fetchFeedback(repo, pr, botLogin)).filter((item) => !handled.has(item.id));
  return actionable(fresh);
}