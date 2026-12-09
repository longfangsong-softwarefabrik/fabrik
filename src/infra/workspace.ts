import { forkName, scopedPath, type CodeRepo } from "../model/code-repo.ts";
import { branchName } from "../model/work.ts";
import { rm } from "node:fs/promises";
import path from "node:path";
import type { Config } from "../config.ts";
import { gh, ghJson, currentToken } from "./gh.ts";
import { runProcess } from "./spawn.ts";
import { logger } from "./log.ts";

const log = logger("workspace");

export type Probe = { ok: true } | { ok: false; reason: string };

const FORK_TIMEOUT_MS = 60_000;
const FORK_POLL_MS = 2_000;

function git(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    runProcess("git", args, { cwd, timeoutMs: 120_000 })
      .then(({ code, stdout, stderr }) => {
        if (code !== 0) {
          reject(new Error(`git ${args.join(" ")} failed: ${stderr.trim() || `exit ${String(code)}`}`));
          return;
        }
        resolve(stdout);
      })
      .catch(reject);
  });
}

function authUrl(fullName: string): string {
  return `https://x-access-token:${currentToken()}@github.com/${fullName}.git`;
}

export async function probeRepo(repo: CodeRepo): Promise<Probe> {
  try {
    const meta = await ghJson<{ allow_forking: boolean; archived: boolean }>(
      ["api", `repos/${repo.upstream}`, "--jq", "{allow_forking,archived}"],
    );
    if (meta.archived) return { ok: false, reason: "upstream is archived" };
    if (!meta.allow_forking) return { ok: false, reason: "forking is disabled on upstream" };
  } catch (error) {
    return { ok: false, reason: `cannot read upstream: ${(error as Error).message}` };
  }

  return { ok: true };
}

async function forkExists(fork: string): Promise<boolean> {
  try {
    await gh(["api", `repos/${fork}`, "--jq", ".full_name"]);
    return true;
  } catch {
    return false;
  }
}

export async function ensureFork(repo: CodeRepo, botLogin: string): Promise<string> {
  const fork = forkName(repo, botLogin);
  if (await forkExists(fork)) return fork;

  log.info("creating fork", { upstream: repo.upstream, fork });
  try {
    await gh(["api", "-X", "POST", `repos/${repo.upstream}/forks`]);
  } catch (error) {
    const message = (error as Error).message;
    if (message.includes("Resource not accessible by personal access token")) {
      throw new Error(
        `cannot fork ${repo.upstream}: the token is a fine-grained PAT and fine-grained tokens cannot call the fork API. Use a classic PAT with the "repo" scope.`,
      );
    }
    throw error;
  }

  const deadline = Date.now() + FORK_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await forkExists(fork)) return fork;
    await new Promise((resolve) => setTimeout(resolve, FORK_POLL_MS));
  }
  throw new Error(`fork ${fork} did not become available within ${FORK_TIMEOUT_MS}ms`);
}

export async function defaultBranch(upstream: string): Promise<string> {
  return (await gh(["api", `repos/${upstream}`, "--jq", ".default_branch"])).trim();
}

export type Worktree = { dir: string; branch: string; fork: string; base: string };

export async function prepareWorktree(
  config: Config,
  repo: CodeRepo,
  number: number,
  botLogin: string,
): Promise<Worktree> {
  const fork = await ensureFork(repo, botLogin);
  const base = await defaultBranch(repo.upstream);
  const branch = branchName(number);
  const dir = scopedPath(config.paths.work, repo.upstream, String(number));

  await rm(dir, { recursive: true, force: true });

  await git(["clone", "--quiet", authUrl(fork), dir], config.paths.work);
  await git(["config", "user.name", botLogin], dir);
  await git(["config", "user.email", `${botLogin}@users.noreply.github.com`], dir);
  await git(["remote", "add", "upstream", `https://github.com/${repo.upstream}.git`], dir);
  await git(["fetch", "--quiet", "upstream", base], dir);
  await git(["checkout", "--quiet", "-B", branch, "FETCH_HEAD"], dir);

  log.info("worktree ready", { number, dir, branch, fork, base });
  return { dir, branch, fork, base };
}
