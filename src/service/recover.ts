// 启动时恢复被中断的 Work：重启后没有进行中的进程，遗留状态必须收敛。
import type { Config } from "../config.ts";
import { gh } from "../infra/gh.ts";
import { logger } from "../infra/log.ts";
import { type CodeRepo } from "../model/code-repo.ts";
import { CodeRepoRepository } from "../infra/sqlite-code-repos.ts";
import { WorkRepository as Works } from "../infra/sqlite-works.ts";
import { transition } from "./transition.ts";

const log = logger("recover");

export async function recoverInterrupted(config: Config, works: Works, codeRepos: CodeRepoRepository): Promise<void> {
  for (const work of works.byState("editing_pr")) {
    // Nothing was published yet: it is safe to just queue it again.
    if (work.pr === undefined) {
      transition(works, work, "queued");
      log.warn("interrupted before a pull request, requeued", { number: work.issueNumber, repo: work.upstream });
      continue;
    }

    const repo = codeRepos.get(work.upstream);
    transition(works, work, "done");
    if (repo !== undefined && !config.dryRun) {
      await commentOnIssue(repo, work.issueNumber, "Interrupted by a restart; dropping this attempt.");
    }
    log.warn("interrupted work abandoned", { number: work.issueNumber, repo: work.upstream });
  }
}

async function commentOnIssue(repo: CodeRepo, number: number, body: string): Promise<void> {
  try {
    await gh(["api", "-X", "POST", `repos/${repo.upstream}/issues/${number}/comments`, `-f`, `body=${body}`]);
  } catch (error) {
    log.warn("issue comment failed", { number, error: (error as Error).message.slice(0, 160) });
  }
}