// CLI 参数解析与 repo add/rm 子命令。
import type { DatabaseSync } from "node:sqlite";
import { rmSync } from "node:fs";
import path from "node:path";
import type { Paths } from "./config.ts";
import { CodeRepoRepository } from "./infra/sqlite-code-repos.ts";

export type Command = "run" | "repo-add" | "repo-rm";
export type Args = { command: Command; operand: string | undefined; repoFilter: string | undefined };

export function parseArgs(argv: string[]): Args {
  const args: Args = { command: "run", operand: undefined, repoFilter: undefined };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] as string;
    if (arg === "--repo") {
      args.repoFilter = argv[index + 1];
      index += 1;
      if (args.repoFilter === undefined) throw new Error("--repo needs an owner/name value");
    } else if (arg === "--help" || arg === "-h") {
      process.stdout.write(
        [
          "usage: node src/main.ts [--repo owner/name]",
          "       node src/main.ts repo add <owner/name>",
          "       node src/main.ts repo rm <owner/name>",
          "",
        ].join("\n"),
      );
      process.exit(0);
    } else if (arg === "repo" && argv[index + 1] !== undefined) {
      const verb = argv[index + 1];
      if (verb !== "add" && verb !== "rm") throw new Error(`unknown repo command ${String(verb)}`);
      args.command = verb === "add" ? "repo-add" : "repo-rm";
      index += 2;
      args.operand = argv[index];
      if (args.operand === undefined) throw new Error(`repo ${verb} needs an owner/name value`);
    } else if (args.command === "run" && !arg.startsWith("-")) {
      throw new Error(`unknown argument ${String(arg)}`);
    }
  }
  return args;
}

export function runCli(args: Args, db: DatabaseSync, paths: Paths): void {
  const upstream = args.operand ?? "";
  if (!/^[^/\s]+\/[^/\s]+$/.test(upstream)) throw new Error(`"${upstream}" must look like owner/name`);
  const codeRepos = new CodeRepoRepository(db);
  if (args.command === "repo-add") {
    codeRepos.declare(upstream);
    process.stdout.write(`declared ${upstream}\n`);
  } else {
    codeRepos.remove(upstream);
    rmSync(path.join(paths.sessions, ...upstream.split("/")), { recursive: true, force: true });
    process.stdout.write(`removed ${upstream} and its works\n`);
  }
}