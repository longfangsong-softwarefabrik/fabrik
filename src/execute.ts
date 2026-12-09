import type { CodeRepo } from "./model/code-repo.ts";
import { scopedPath } from "./model/code-repo.ts";
import { runAgent } from "./infra/agent.ts";
import { commitCount } from "./infra/git.ts";
import { readFileSync } from "node:fs";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Config } from "./config.ts";
import type { Worktree } from "./infra/workspace.ts";
import { logger } from "./infra/log.ts";

const log = logger("execute");

export type Verdict = "done" | "stuck";

export type Execution = {
  verdict: Verdict;
  summary: string;
  stuckReason: string | undefined;
  commits: number;
};

type IssueDetail = { title: string; body: string; comments: string[] };

const SYSTEM = `You are fixing a GitHub issue in a checked-out repository. Work only inside the current directory.

Rules:
- Read the surrounding code before changing anything. Follow existing style.
- Make the smallest change that fully satisfies the issue.
- Commit as you go with messages that reference the issue number.
- Never push, never force-push, never rebase, never switch branches.
- If the task turns out to be impossible or underspecified, stop and report that instead of guessing.

When you finish, write a JSON file to the path given below:
{"status":"done","summary":"what you changed"}
or
{"status":"stuck","summary":"what you tried","stuckReason":"what blocked you"}`;

function buildPrompt(
  repo: CodeRepo,
  number: number,
  detail: IssueDetail,
  context: string,
  resultPath: string,
  repairNote: string | undefined,
): string {
  const comments =
    detail.comments.length === 0
      ? "(no comments)"
      : detail.comments.map((body, index) => `--- comment ${index + 1} ---\n${body}`).join("\n");
  const parts = [
    SYSTEM,
    "",
    `CodeRepo: ${repo.upstream}`,
    `Result file: ${resultPath}`,
    "",
    context,
    "",
    `Issue #${number}: ${detail.title}`,
    "",
    detail.body === "" ? "(empty body)" : detail.body,
    "",
    "## Comments",
    comments,
  ];
  if (repairNote !== undefined) parts.push("", "## Previous attempt failed", repairNote);
  return parts.join("\n");
}



function readResult(resultPath: string): { status?: string; summary?: string; stuckReason?: string } | undefined {
  try {
    return JSON.parse(readFileSync(resultPath, "utf8")) as { status?: string; summary?: string; stuckReason?: string };
  } catch {
    return undefined;
  }
}

export async function execute(
  config: Config,
  repo: CodeRepo,
  number: number,
  detail: IssueDetail,
  context: string,
  worktree: Worktree,
  initialNote?: string,
): Promise<Execution> {
  const resultPath = scopedPath(path.join(config.paths.root, "results"), repo.upstream, `${number}.json`);
  mkdirSync(path.dirname(resultPath), { recursive: true });
  const logFile = scopedPath(config.paths.logs, repo.upstream, `exec-${number}.jsonl`);
  mkdirSync(path.dirname(logFile), { recursive: true });

  // One attempt per call. Retrying a red pull request belongs to the tick loop (which has no
  // round cap); retrying a failed agent run inside one call is not our business anymore.
  const prompt = buildPrompt(repo, number, detail, context, resultPath, initialNote);
  log.info("executing", { number, repair: initialNote !== undefined });

  try {
    await runAgent(prompt, worktree.dir, logFile, config.executeTimeoutMs);
  } catch (error) {
    const message = (error as Error).message;
    log.warn("execution failed", { number, error: message });
    return { verdict: "stuck", summary: "", stuckReason: message, commits: await commitCount(worktree) };
  }

  const reported = readResult(resultPath);
  const commits = await commitCount(worktree);
  log.info("execution result", { number, status: reported?.status, commits });

  if (reported?.status === "stuck") {
    return { verdict: "stuck", summary: reported.summary ?? "", stuckReason: reported.stuckReason ?? "agent reported stuck", commits };
  }
  if (reported?.status === "done" && commits > 0) {
    return { verdict: "done", summary: reported.summary ?? "", stuckReason: undefined, commits };
  }

  const reason = reported?.status !== "done" ? "agent did not write a result file" : "no commits were made";
  return { verdict: "stuck", summary: reported?.summary ?? "", stuckReason: reason, commits };
}
