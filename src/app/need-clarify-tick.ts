import type { Paths } from "../config.ts";
import type { WorkRepository } from "../infra/sqlite-works.ts";
import type { CodeRepoRepository } from "../infra/sqlite-code-repos.ts";
import { listIssueComments, loadIssueAuthor } from "../infra/issues.ts";
import { logger } from "../infra/log.ts";
import { staleReason } from "./pick-up-work.ts";
import { transition } from "./transition.ts";

const log = logger("need-clarify-tick");

/**
 * One tick over every Work in need_clarify:
 *   - If the issue was closed, assigned, or already referenced by a PR, drop it into done.
 *   - If the issue author has commented after the last Clarification request, requeue it so
 *     the next dequeue re-triages with the author's Clarification in the issue comments.
 */
export async function needClarifyTick(
  paths: Paths,
  works: WorkRepository,
  codeRepos: CodeRepoRepository,
): Promise<void> {
  for (const work of works.byState("need_clarify")) {
    const repo = codeRepos.get(work.upstream);
    if (repo === undefined) {
      transition(paths, works, work, "done");
      continue;
    }

    const stale = await staleReason(repo, work.issueNumber);
    if (stale !== undefined) {
      log.info("need_clarify dropped", { repo: repo.upstream, number: work.issueNumber, reason: stale });
      transition(paths, works, work, "done");
      continue;
    }

    try {
      const author = await loadIssueAuthor(repo.upstream, work.issueNumber);
      const comments = await listIssueComments(repo.upstream, work.issueNumber);
      const hasClarification = comments.some(
        (comment) => comment.author === author && !work.handledClarificationIds.includes(comment.id),
      );
      if (!hasClarification) continue;

      transition(paths, works, work, "queued");
      log.info("clarification received, requeued", { repo: repo.upstream, number: work.issueNumber });
    } catch (error) {
      log.warn("clarify check failed", {
        repo: repo.upstream,
        number: work.issueNumber,
        error: (error as Error).message.slice(0, 200),
      });
    }
  }
}
