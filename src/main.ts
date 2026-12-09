import { mkdirSync } from "node:fs";
import { loadConfig, readToken, type Config } from "./config.ts";
import { openDb } from "./infra/db.ts";
import { configureLogs, logger } from "./infra/log.ts";

const log = logger("main");
import { parseArgs, runCli, type Args } from "./cli.ts";
import { pollCodeRepo } from "./service/poll-code-repo.ts";
import { prTick } from "./service/pr-tick.ts";
import { dequeueTick } from "./service/pick-up-work.ts";
import { recoverInterrupted } from "./service/recover.ts";
import { acquireLock, type Lock } from "./infra/lock.ts";
import { type CodeRepo } from "./model/code-repo.ts";
import { configureGh, ghJson } from "./infra/gh.ts";
import { probeRepo } from "./infra/workspace.ts";
import { CodeRepoRepository } from "./infra/sqlite-code-repos.ts";
import { WorkRepository as Works } from "./infra/sqlite-works.ts";

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const root = process.cwd();
  const config: Config = await loadConfig({ root, ...args });
  mkdirSync(config.paths.work, { recursive: true });

  const db = openDb(config.paths.db);
  if (args.command !== "run") {
    runCli(args, db);
    return;
  }

  const works = new Works(db);
  const codeRepos = new CodeRepoRepository(db);

  let repos = codeRepos.list();
  if (args.repoFilter !== undefined) {
    repos = repos.filter((repo) => repo.upstream === args.repoFilter);
    if (repos.length === 0) throw new Error(`repo ${args.repoFilter} is not declared`);
  }
  if (repos.length === 0) throw new Error("no code repo declared; use `repo add owner/name`");

  configureLogs(config.paths.logs);
  configureGh(await readToken(config.paths.env));
  let lock: Lock | undefined;
  try {
    lock = acquireLock(config.paths.root);
  } catch (error) {
    throw error;
  }

  const abort = new AbortController();
  const stop = (): void => {
    log.info("shutdown requested");
    abort.abort();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  const botLogin = config.botLogin ?? (await ghJson<{ login: string }>(["api", "user"])).login;
  log.info("acting as", { botLogin });

  const polled: CodeRepo[] = [];
  for (const repo of repos) {
    const probe = await probeRepo(repo);
    if (probe.ok) polled.push(repo);
    else log.error("repo unusable, not polling", { repo: repo.upstream, reason: probe.reason });
  }
  if (polled.length === 0) throw new Error("no usable repo after probing");

  await recoverInterrupted(config, works, codeRepos);

  log.info("started", {
    dryRun: config.dryRun,
    once: config.once,
    repos: polled.map((repo) => repo.upstream),
    db: config.paths.db,
  });

  const inFlight = new Set<Promise<void>>();

  try {
    while (!abort.signal.aborted) {
      for (const repo of polled) {
        try {
          await pollCodeRepo(repo, works);
        } catch (error) {
          log.error("polling failed for repo", { repo: repo.upstream, error: (error as Error).message });
        }
      }
      await dequeueTick(config, works, codeRepos, botLogin, inFlight);
      await prTick(config, works, codeRepos, botLogin, inFlight);
      if (config.once) break;
      await sleep(config.pollIntervalMs, abort.signal);
    }
  } finally {
    if (inFlight.size > 0) {
      log.info("waiting for in-flight work", { count: inFlight.size });
      await Promise.allSettled([...inFlight]);
    }
    lock.release();
    log.info("stopped");
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`fatal: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exit(1);
});