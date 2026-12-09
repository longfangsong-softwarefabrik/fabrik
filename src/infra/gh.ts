import { execFile } from "node:child_process";
import type { CodeRepo } from "../model/code-repo.ts";
import { logger } from "./log.ts";

const log = logger("gh");

export type GhIssue = {
  number: number;
  title: string;
  createdAt: string;
  assignees: { login: string }[];
  labels: { name: string }[];
};

let token: string | undefined;

/** Called once at bootstrap; every gh call in the process uses this identity. */
export function configureGh(value: string): void {
  token = value;
  // Agents run with the inherited environment, so give them gh access too.
  process.env.GH_TOKEN = value;
}

/** For the one place that needs the raw secret: cloning over https. */
export function currentToken(): string {
  if (token === undefined) throw new Error("gh is not configured");
  return token;
}

function run(args: string[], env?: NodeJS.ProcessEnv): Promise<string> {
  if (token === undefined) throw new Error("gh is not configured");
  const auth = token;
  return new Promise((resolve, reject) => {
    execFile(
      "gh",
      args,
      {
        maxBuffer: 32 * 1024 * 1024,
        env: { ...process.env, ...env, GH_TOKEN: auth },
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(`gh ${args.join(" ")} failed: ${stderr.trim() || error.message}`));
          return;
        }
        resolve(stdout);
      },
    );
  });
}

export async function ghJson<T>(args: string[]): Promise<T> {
  return JSON.parse(await run(args)) as T;
}

export function gh(args: string[], env?: NodeJS.ProcessEnv): Promise<string> {
  return run(args, env);
}

export function listOpenIssues(upstream: string, createdAfter: string | undefined): Promise<GhIssue[]> {
  const args = [
    "issue",
    "list",
    "-R",
    upstream,
    "--state",
    "open",
    "--limit",
    "100",
    "--json",
    "number,title,createdAt,assignees,labels",
  ];
  if (createdAfter !== undefined) args.push("--search", `created:>=${createdAfter.slice(0, 10)}`);
  return ghJson<GhIssue[]>(args);
}

export async function requestReview(repo: CodeRepo, pr: number, reviewer: string): Promise<boolean> {
  try {
    await gh(["api", "-X", "POST", `repos/${repo.upstream}/pulls/${pr}/requested_reviewers`, "-f", `reviewers[]=${reviewer}`]);
    return true;
  } catch (error) {
    log.warn("could not request review, relying on the body mention", { pr, error: (error as Error).message.slice(0, 200) });
    return false;
  }
}

type WorkflowRun = { id: number; status: string; conclusion: string | null; created_at: string };

export type CiPoll = { state: "none" | "pending" | "green" | "red"; detail: string };

/** The newest CI run triggered by `branch` after `sinceIso`, as a single snapshot. */
export async function latestRun(repo: CodeRepo, branch: string, sinceIso: string): Promise<CiPoll> {
  const runs = await ghJson<WorkflowRun[]>(
    ["api", `repos/${repo.upstream}/actions/runs?branch=${encodeURIComponent(branch)}&per_page=1`, "--jq", ".workflow_runs"],
  ).catch(() => [] as WorkflowRun[]);

  const run = runs.filter((candidate) => candidate.created_at >= sinceIso)[0];
  if (run === undefined) return { state: "none", detail: "no workflow run for this commit" };
  if (run.status !== "completed") return { state: "pending", detail: `workflow run ${run.id}: ${run.status}` };
  if (run.conclusion === "success") return { state: "green", detail: `workflow run ${run.id} succeeded` };
  if (run.conclusion === "action_required") return { state: "pending", detail: `workflow run ${run.id} awaiting approval` };
  return { state: "red", detail: `workflow run ${run.id}: ${run.conclusion ?? run.status}` };
}
