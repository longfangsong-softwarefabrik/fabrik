import type { Config } from "../config.ts";
import { type Work } from "../model/work.ts";
import { WorkRepository } from "../infra/sqlite-works.ts";
import { type CodeRepo } from "../model/code-repo.ts";
import { CodeRepoRepository } from "../infra/sqlite-code-repos.ts";
import { claimNext, releaseSlot } from "./slots.ts";
import { execute } from "../execute.ts";
import { createPR } from "./create-pr.ts";
import { loadIssueDetail, loadRepoContext, triage } from "../triage.ts";
import { prepareWorktree } from "../infra/workspace.ts";
import { ghJson } from "../infra/gh.ts";
import { logger } from "../infra/log.ts";
import { launch } from "./in-flight.ts";

const log = logger("pick-up");

/** Things that can happen to a queued issue while it waits. */
async function staleReason(repo: CodeRepo, number: number): Promise<string | undefined> {
  try {
    const issue = await ghJson<{ state: string; assignees: { login: string }[] }>(
      ["api", `repos/${repo.upstream}/issues/${number}`, "--jq", '{state, assignees: [.assignees[].login]}'],
    );
    if (issue.state !== "open") return `issue is ${issue.state}`;
    const assigned = issue.assignees[0];
    if (assigned !== undefined) return `claimed by ${assigned.login}`;
  } catch {
    /* a stale check that fails should not drop the work */
  }

  const linked = await ghJson<unknown[]>(
    ["api", `repos/${repo.upstream}/issues/${number}/timeline`, "--jq", '[.[] | select(.event == "cross-referenced") | .source.issue.pull_request] | map(select(. != null))'],
  ).catch(() => [] as unknown[]);
  return linked.length === 0 ? undefined : "a pull request already references it";
}

/** Claims queued works down the queue and launches one pickUp per claimed work. */
export async function dequeueTick(
  config: Config,
  works: WorkRepository,
  codeRepos: CodeRepoRepository,
  botLogin: string,
  inFlight: Set<Promise<void>>,
): Promise<void> {
  const contexts = new Map<string, string>();

  for (const work of claimNext(config, works)) {
    const repo = codeRepos.get(work.upstream);
    if (repo === undefined) {
      releaseSlot(works, work, "done");
      continue;
    }

    launch(inFlight, () => pickUp(config, repo, work, works, contexts, botLogin));
  }
}

async function pickUp(
  config: Config,
  repo: CodeRepo,
  work: Work,
  works: WorkRepository,
  contexts: Map<string, string>,
  botLogin: string,
): Promise<void> {
  let next: "done" | "waiting_for_ci" = "done";

  try {
    const stale = await staleReason(repo, work.issueNumber);
    if (stale !== undefined) {
      log.info("dropped at dequeue", { repo: repo.upstream, number: work.issueNumber, reason: stale });
      return;
    }

    let context = contexts.get(repo.upstream);
    if (context === undefined) {
      context = await loadRepoContext(repo.upstream);
      contexts.set(repo.upstream, context);
    }

    const outcome = await triage(config, repo, work.issueNumber, context);
    log.info("triaged", {
      repo: repo.upstream,
      number: work.issueNumber,
      lane: outcome.lane,
      reason: outcome.reason,
      fallback: outcome.fallback,
      durationMs: outcome.durationMs,
    });

    if (outcome.lane !== "take") return;

    next = await runWork(config, repo, work, context, botLogin);
  } catch (error) {
    log.error("dequeue failed", { number: work.issueNumber, error: (error as Error).message });
  } finally {
    releaseSlot(works, work, next);
  }
}

/** Runs one claimed work and reports where its slot goes. */
async function runWork(config: Config, repo: CodeRepo, work: Work, context: string, botLogin: string): Promise<"done" | "waiting_for_ci"> {
  try {
    const worktree = await prepareWorktree(config, repo, work.issueNumber, botLogin);
    const detail = await loadIssueDetail(repo.upstream, work.issueNumber);
    const execution = await execute(config, repo, work.issueNumber, detail, context, worktree);
    log.info("execution finished", {
      number: work.issueNumber,
      verdict: execution.verdict,
      commits: execution.commits,
    });

    if (execution.verdict !== "done") {
      log.info("stuck, nothing published", {
        number: work.issueNumber,
        reason: execution.stuckReason ?? "unknown",
        commits: execution.commits,
      });
      return "done";
    }

    if (config.dryRun) {
      log.info("dry-run: skipping push and pull request", { number: work.issueNumber });
      return "done";
    }

    work.pr = await createPR(config, repo, work.issueNumber, detail.title, worktree);
    return "waiting_for_ci";
  } catch (error) {
    log.error("work failed", { number: work.issueNumber, error: (error as Error).message });
    return "done";
  }
}