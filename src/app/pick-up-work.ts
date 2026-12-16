import type { Config, Paths } from "../config.ts";
import { MAX_CLARIFICATION_ROUNDS, type Work } from "../model/work.ts";
import { WorkRepository } from "../infra/sqlite-works.ts";
import { type CodeRepo } from "../model/code-repo.ts";
import { CodeRepoRepository } from "../infra/sqlite-code-repos.ts";
import { claimNext, releaseSlot, type ReleaseTo } from "./slots.ts";
import { execute } from "../service/execute.ts";
import { createPR } from "../service/create-pr.ts";
import { loadRepoContext, triage, type TriageOutcome } from "../service/triage.ts";
import { postClarificationRequest, postTooBigReminder } from "../service/clarification.ts";
import { listIssueComments, loadIssueDetail } from "../infra/issues.ts";
import { prepareWorktree } from "../infra/workspace.ts";
import { ghJson } from "../infra/gh.ts";
import { logger } from "../infra/log.ts";
import { launch } from "./in-flight.ts";

const log = logger("pick-up");

/** Things that can happen to a queued issue while it waits. */
export async function staleReason(repo: CodeRepo, number: number): Promise<string | undefined> {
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
  paths: Paths,
  works: WorkRepository,
  codeRepos: CodeRepoRepository,
  botLogin: string,
  inFlight: Set<Promise<void>>,
): Promise<void> {
  const contexts = new Map<string, string>();

  for (const work of claimNext(paths, config, works)) {
    const repo = codeRepos.get(work.upstream);
    if (repo === undefined) {
      releaseSlot(paths, works, work, "done");
      continue;
    }

    launch(inFlight, () => pickUp(config, paths, repo, work, works, contexts, botLogin));
  }
}

async function pickUp(
  config: Config,
  paths: Paths,
  repo: CodeRepo,
  work: Work,
  works: WorkRepository,
  contexts: Map<string, string>,
  botLogin: string,
): Promise<void> {
  let next: ReleaseTo = "done";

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

    const outcome = await triage(paths, config.triageTimeoutMs, repo, work.issueNumber, context);
    log.info("triaged", {
      repo: repo.upstream,
      number: work.issueNumber,
      lane: outcome.lane,
      reason: outcome.reason,
      fallback: outcome.fallback,
      durationMs: outcome.durationMs,
    });

    if (outcome.lane === "leave") return;

    if (outcome.lane === "need-clarify") {
      next = await runNeedClarify(repo, work, outcome, botLogin);
      return;
    }

    next = await runWork(config, paths, repo, work, context, botLogin);
  } catch (error) {
    log.error("dequeue failed", { number: work.issueNumber, error: (error as Error).message });
  } finally {
    releaseSlot(paths, works, work, next);
  }
}

/** Posts a Clarification request or, at the round cap, a Too-big reminder; returns where the slot goes. */
async function runNeedClarify(
  repo: CodeRepo,
  work: Work,
  outcome: TriageOutcome,
  botLogin: string,
): Promise<ReleaseTo> {
  const detail = await loadIssueDetail(repo.upstream, work.issueNumber);

  if (work.clarificationRounds >= MAX_CLARIFICATION_ROUNDS) {
    await postTooBigReminder(repo, work.issueNumber, botLogin, detail.author, outcome.reason);
    return "done";
  }

  const comments = await listIssueComments(repo.upstream, work.issueNumber).catch((error: unknown) => {
    log.warn("could not list comments for handled Clarifications", {
      number: work.issueNumber,
      error: (error as Error).message.slice(0, 200),
    });
    return [];
  });

  await postClarificationRequest(repo, work.issueNumber, botLogin, detail.author, outcome.questions ?? []);
  work.addHandledClarifications(
    comments.filter((comment) => comment.author === detail.author).map((comment) => comment.id),
  );
  log.info("clarification requested", {
    repo: repo.upstream,
    number: work.issueNumber,
    round: work.clarificationRounds,
  });
  return "need_clarify";
}

/** Runs one claimed work and reports where its slot goes. */
async function runWork(
  config: Config,
  paths: Paths,
  repo: CodeRepo,
  work: Work,
  context: string,
  botLogin: string,
): Promise<"done" | "waiting_for_ci"> {
  try {
    const worktree = await prepareWorktree(paths, repo, work.issueNumber, botLogin);
    const detail = await loadIssueDetail(repo.upstream, work.issueNumber);
    const outcome = await execute(paths, config.executeTimeoutMs, repo, work.issueNumber, detail, context, worktree);

    // Done requires the process to have completed and real commits: a claimed fix with an empty diff is not a fix.
    if (!outcome.completed || outcome.commits === 0) {
      log.info("stuck, nothing published", { number: work.issueNumber });
      return "done";
    }

    work.pr = await createPR(paths, repo, work.issueNumber, detail.title, worktree);
    return "waiting_for_ci";
  } catch (error) {
    log.error("work failed", { number: work.issueNumber, error: (error as Error).message });
    return "done";
  }
}