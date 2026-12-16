// 启动时恢复被中断的 Work：重启后没有进行中的进程，遗留状态必须收敛。
import type { Paths } from "../config.ts";
import { commentOnIssue } from "../infra/issues.ts";
import { logger } from "../infra/log.ts";
import { CodeRepoRepository } from "../infra/sqlite-code-repos.ts";
import { WorkRepository as Works } from "../infra/sqlite-works.ts";
import { transition } from "./transition.ts";

const log = logger("recover");

export async function recoverInterrupted(paths: Paths, works: Works, codeRepos: CodeRepoRepository): Promise<void> {
  for (const work of works.byState("editing_pr")) {
    // Nothing was published yet: it is safe to just queue it again.
    if (work.pr === undefined) {
      transition(paths, works, work, "queued");
      log.warn("interrupted before a pull request, requeued", { number: work.issueNumber, repo: work.upstream });
      continue;
    }

    const repo = codeRepos.get(work.upstream);
    transition(paths, works, work, "done");
    if (repo !== undefined) {
      try {
        await commentOnIssue(repo.upstream, work.issueNumber, "Interrupted by a restart; dropping this attempt.");
      } catch (error) {
        log.warn("issue comment failed", { number: work.issueNumber, error: (error as Error).message.slice(0, 160) });
      }
    }
    log.warn("interrupted work abandoned", { number: work.issueNumber, repo: work.upstream });
  }
}