import type { CodeRepo } from "../model/code-repo.ts";
import type { WorkRepository } from "../infra/sqlite-works.ts";
import { rejectionReason } from "../model/work.ts";
import { listOpenIssues, type GhIssue } from "../infra/gh.ts";
import { logger } from "../infra/log.ts";

const log = logger("poll");

/**
 * Polls one CodeRepo and gives every eligible issue that has no Work yet a
 * `queued` one. Never triages, never looks at slots and never touches an
 * existing Work — once a row exists the issue will not come back.
 *
 * Throws if the repo cannot be listed; isolating that is the caller's job.
 */
export async function pollCodeRepo(repo: CodeRepo, works: WorkRepository): Promise<void> {
  const issues = await listOpenIssues(repo.upstream, repo.addedAt);

  for (const issue of issues) {
    if (works.find(repo.upstream, issue.number) !== undefined) continue;

    const reason = rejectionReason(
      { assigneeCount: issue.assignees.length, labelNames: issue.labels.map((label) => label.name), createdAt: issue.createdAt },
      repo.addedAt,
    );
    if (reason !== undefined) {
      log.info("issue skipped", { repo: repo.upstream, number: issue.number, reason });
      continue;
    }

    works.insert(repo.upstream, issue.number, "queued");
    log.info("issue queued", { repo: repo.upstream, number: issue.number });
  }
}
