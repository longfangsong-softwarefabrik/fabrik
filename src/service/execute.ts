import type { CodeRepo } from "../model/code-repo.ts";
import { renderIssue, type IssueDetail } from "../model/issue.ts";
import { scopedPath } from "../model/code-repo.ts";
import { runAgent } from "../infra/agent.ts";
import { commitCount } from "../infra/git.ts";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Paths } from "../config.ts";
import type { Worktree } from "../infra/workspace.ts";
import { logger } from "../infra/log.ts";

const log = logger("execute");

const SYSTEM = `You are fixing a GitHub issue in a checked-out repository. Work only inside the current directory.

Rules:
- Read the surrounding code before changing anything. Follow existing style.
- Make the smallest change that fully satisfies the issue.
- Commit as you go with messages that reference the issue number.
- Never push, never force-push, never rebase, never switch branches.

When you finish, write a JSON file to the path given below:
{"status":"done","summary":"what you changed"}`;

function buildPrompt(
  repo: CodeRepo,
  number: number,
  detail: IssueDetail,
  context: string,
  resultPath: string,
  repairNote: string | undefined,
): string {
  const parts = [
    SYSTEM,
    "",
    `CodeRepo: ${repo.upstream}`,
    `Result file: ${resultPath}`,
    "",
    context,
    "",
    renderIssue(number, detail),
  ];
  if (repairNote !== undefined) parts.push("", "## Previous attempt failed", repairNote);
  return parts.join("\n");
}



export async function execute(
  paths: Paths,
  executeTimeoutMs: number,
  repo: CodeRepo,
  number: number,
  detail: IssueDetail,
  context: string,
  worktree: Worktree,
  initialNote?: string,
): Promise<{ completed: boolean; commits: number }> {
  const resultPath = scopedPath(path.join(paths.root, "results"), repo.upstream, `${number}.json`);
  mkdirSync(path.dirname(resultPath), { recursive: true });
  const logFile = scopedPath(paths.logs, repo.upstream, `exec-${number}.jsonl`);
  mkdirSync(path.dirname(logFile), { recursive: true });

  // One attempt per call. Retrying a red pull request belongs to the tick loop (which has no
  // round cap); retrying a failed agent run inside one call is not our business anymore.
  const prompt = buildPrompt(repo, number, detail, context, resultPath, initialNote);
  log.info("executing", { number, repair: initialNote !== undefined });

  let completed = false;
  try {
    await runAgent(prompt, worktree.dir, logFile, executeTimeoutMs);
    completed = true;
  } catch (error) {
    log.warn("execution failed", { number, error: (error as Error).message });
  }

  const commits = await commitCount(worktree);
  log.info("attempt finished", { number, completed, commits });

  return { completed, commits };
}
