import path from "node:path";

/** CodeRepo：Factory 被允许动手的仓库。目前只登记自己的仓库。 */
export type CodeRepo = {
  upstream: string;
  addedAt?: string;
};

/** Path scoped to one CodeRepo, so equal issue/PR numbers in two repos never collide. */
export function scopedPath(base: string, upstream: string, ...rest: string[]): string {
  return path.join(base, ...upstream.split("/"), ...rest);
}

export function repoName(repo: { upstream: string }): string {
  return repo.upstream.split("/")[1] ?? "";
}

export function forkName(repo: { upstream: string }, botLogin: string): string {
  return `${botLogin}/${repoName(repo)}`;
}