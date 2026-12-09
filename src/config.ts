import { readFile } from "node:fs/promises";
import path from "node:path";

export type Paths = {
  root: string;
  db: string;
  logs: string;
  work: string;
  env: string;
};

export type Config = {
  dryRun: boolean;
  once: boolean;
  pollIntervalMs: number;
  /** Concurrent works allowed inside one CodeRepo. */
  maxPerRepo: number;
  /** Concurrent works allowed across the whole Factory. */
  maxGlobal: number;
  executeTimeoutMs: number;
  triageTimeoutMs: number;
  triageModel: string | undefined;
  botLogin: string | undefined;
  reviewer: string | undefined;
  /** How this Factory instance refers to itself in commits and PR bodies. */
  botName: string;

  paths: Paths;
};

export type LoadOptions = {
  root: string;
  dryRun: boolean;
  once: boolean;
  repoFilter: string | undefined;
};

const MIN_POLL_MS = 10_000;

function fail(message: string): never {
  throw new Error(`config: ${message}`);
}

function parseInterval(raw: Record<string, unknown>, key: string, fallback: number): number {
  const value = raw[key] ?? fallback;
  if (typeof value !== "number" || !Number.isFinite(value)) fail(`${key} must be a number`);
  if (value < MIN_POLL_MS) fail(`${key} must be at least ${MIN_POLL_MS}`);
  return value;
}

export async function loadConfig(options: LoadOptions): Promise<Config> {
  const raw = JSON.parse(await readFile(path.join(options.root, "config.json"), "utf8")) as Record<
    string,
    unknown
  >;

  const maxPerRepoRaw = raw["maxPerRepo"] ?? 1;
  if (typeof maxPerRepoRaw !== "number" || !Number.isInteger(maxPerRepoRaw) || maxPerRepoRaw < 1)
    fail("maxPerRepo must be an integer >= 1");

  const maxGlobalRaw = raw["maxGlobal"] ?? 3;
  if (typeof maxGlobalRaw !== "number" || !Number.isInteger(maxGlobalRaw) || maxGlobalRaw < 1)
    fail("maxGlobal must be an integer >= 1");

  const executeTimeoutRaw = raw["executeTimeoutMs"] ?? 1_800_000;
  if (typeof executeTimeoutRaw !== "number" || executeTimeoutRaw < 1000) fail("executeTimeoutMs must be a number >= 1000");

  const triageTimeoutRaw = raw["triageTimeoutMs"] ?? 180_000;
  if (typeof triageTimeoutRaw !== "number" || triageTimeoutRaw < 1000) fail("triageTimeoutMs must be a number >= 1000");

  const reviewerRaw = raw["reviewer"];
  if (reviewerRaw !== undefined && typeof reviewerRaw !== "string") fail("reviewer must be a string");

  const botNameRaw = raw["botName"] ?? "fabrik";
  if (typeof botNameRaw !== "string") fail("botName must be a string");

  const botLoginRaw = raw["botLogin"];
  if (botLoginRaw !== undefined && typeof botLoginRaw !== "string") fail("botLogin must be a string");

  const triageModelRaw = raw["triageModel"];
  if (triageModelRaw !== undefined && typeof triageModelRaw !== "string") fail("triageModel must be a string");

  const root = options.dryRun ? path.join(options.root, ".fabrik", "dry-run") : path.join(options.root, ".fabrik");

  return {
    dryRun: options.dryRun,
    once: options.once,
    pollIntervalMs: parseInterval(raw, "pollIntervalMs", 180_000),
    maxPerRepo: maxPerRepoRaw,
    maxGlobal: maxGlobalRaw,
    executeTimeoutMs: executeTimeoutRaw,
    triageTimeoutMs: triageTimeoutRaw,
    triageModel: triageModelRaw,
    botLogin: botLoginRaw,
    reviewer: reviewerRaw,
    botName: botNameRaw,

    paths: {
      root,
      db: path.join(root, "fabrik.db"),
      logs: path.join(root, "logs"),
      work: path.join(root, "work"),
      env: path.join(options.root, ".fabrik", ".env"),
    },
  };
}

export async function readToken(envPath: string): Promise<string> {
  const text = await readFile(envPath, "utf8");
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    if (trimmed.slice(0, eq).trim() !== "TOKEN") continue;
    const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (value !== "") return value;
  }
  throw new Error(`no TOKEN= line in ${envPath}`);
}
