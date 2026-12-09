import { runProcess, tryRunProcess } from "./spawn.ts";
import type { Config } from "../config.ts";
import type { Worktree } from "./workspace.ts";

function git(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    runProcess("git", args, { cwd, timeoutMs: 60_000 })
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

export async function addTrailers(config: Config, worktree: Worktree): Promise<number> {
  const base = worktree.base;
  const count = Number.parseInt((await git(["rev-list", "--count", `upstream/${base}..HEAD`], worktree.dir)).trim(), 10) || 0;
  if (count === 0) return 0;
  const trailer = `Co-authored-by: ${config.botName} <${config.botName}@localhost>`;
  const exec = `git log -1 --format=%B | grep -q "Co-authored-by: ${config.botName}" || git commit --amend --no-edit --trailer "${trailer}"`;
  await git(["rebase", `upstream/${base}`, "--exec", exec], worktree.dir);
  return count;
}

export async function push(worktree: Worktree, branch: string): Promise<void> {
  try {
    await git(["push", "--quiet", "--set-upstream", "origin", branch], worktree.dir);
  } catch (error) {
    const message = (error as Error).message;
    if (message.includes("without `workflow` scope")) {
      throw new Error(
        "push rejected: the change touches .github/workflows, so the token needs the classic \"workflow\" scope in addition to \"public_repo\".",
      );
    }
    throw error;
  }
}

/** Committer date of the worktree HEAD: the anchor every CI window is measured from. */
export function headCommittedAt(dir: string): Promise<string | undefined> {
  return tryRunProcess("git", ["log", "-1", "--format=%cI"], { cwd: dir, timeoutMs: 30_000 });
}

export async function deleteBranch(dir: string, branch: string): Promise<void> {
  await tryRunProcess("git", ["push", "--quiet", "origin", "--delete", branch], { cwd: dir, timeoutMs: 60_000 });
}

/** Number of commits on the current branch ahead of the upstream base. */
export async function commitCount(worktree: Worktree): Promise<number> {
  const out = await tryRunProcess("git", ["rev-list", "--count", `upstream/${worktree.base}..HEAD`], { cwd: worktree.dir, timeoutMs: 30_000 });
  return Number.parseInt(out ?? "", 10) || 0;
}