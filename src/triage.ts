import type { CodeRepo } from "./model/code-repo.ts";
import { scopedPath } from "./model/code-repo.ts";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Config } from "./config.ts";
import { runTriageAgent } from "./infra/agent.ts";
import { gh, ghJson } from "./infra/gh.ts";
import { logger } from "./infra/log.ts";

const log = logger("triage");

export type Lane = "take" | "leave";

export type TriageOutcome = {
  lane: Lane;
  reason: string;
  durationMs: number;
  fallback?: "unparseable" | "timeout" | "pi-error";
};

export type IssueDetail = { title: string; body: string; comments: string[] };

const MAX_CONTEXT_CHARS = 4000;
const MAX_BODY_CHARS = 6000;
const MAX_COMMENTS = 20;
const MAX_COMMENT_CHARS = 800;

const SYSTEM = `You triage GitHub issues for an autonomous coding agent.
Read the issue and decide exactly one lane.

take  - the agent can plausibly produce a correct pull request without asking anyone anything.
leave - anything else: ambiguous requirements, needs a decision, needs discussion, too large,
        needs hardware/manual verification, or already looks handled.

Rules:
- When unsure, choose leave.
- "question" style issues that expect an answer rather than code changes are leave.
- Judge two separate axes: how hard it is, and how completely it is specified.
- Never invent facts about the repository.

Answer with one JSON object and nothing else:
{"lane":"take","reason":"one short sentence"} or {"lane":"leave","reason":"one short sentence"}`;

function truncate(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max)}\n…[truncated]`;
}

async function readRepoFile(upstream: string, file: string): Promise<string> {
  try {
    const base64 = await gh(["api", `repos/${upstream}/contents/${file}`, "-q", ".content"]);
    return truncate(Buffer.from(base64, "base64").toString("utf8"), MAX_CONTEXT_CHARS);
  } catch {
    return "";
  }
}

async function readReadme(upstream: string): Promise<string> {
  try {
    const base64 = await gh(["api", `repos/${upstream}/readme`, "-q", ".content"]);
    return truncate(Buffer.from(base64, "base64").toString("utf8"), MAX_CONTEXT_CHARS);
  } catch {
    return "";
  }
}

export async function loadRepoContext(upstream: string): Promise<string> {
  const [readme, context] = await Promise.all([readReadme(upstream), readRepoFile(upstream, "CONTEXT.md")]);
  const parts: string[] = [];
  if (readme !== "") parts.push(`## README\n${readme}`);
  if (context !== "") parts.push(`## CONTEXT.md\n${context}`);
  return parts.length === 0 ? "(no repository documentation)" : parts.join("\n\n");
}

export async function loadIssueDetail(upstream: string, number: number): Promise<IssueDetail> {
  const raw = await ghJson<{ title: string; body: string; comments: { body: string }[] }>(
    ["issue", "view", String(number), "-R", upstream, "--json", "title,body,comments"],
  );
  return {
    title: raw.title,
    body: truncate(raw.body ?? "", MAX_BODY_CHARS),
    comments: (raw.comments ?? []).slice(0, MAX_COMMENTS).map((c) => truncate(c.body ?? "", MAX_COMMENT_CHARS)),
  };
}

function buildPrompt(repo: CodeRepo, context: string, detail: IssueDetail, number: number): string {
  const comments =
    detail.comments.length === 0
      ? "(no comments)"
      : detail.comments.map((body, index) => `--- comment ${index + 1} ---\n${body}`).join("\n");
  return [
    SYSTEM,
    "",
    `CodeRepo: ${repo.upstream}`,
    "",
    context,
    "",
    `Issue #${number}: ${detail.title}`,
    "",
    detail.body === "" ? "(empty body)" : detail.body,
    "",
    "## Comments",
    comments,
  ].join("\n");
}

function extractText(events: string): string {
  let last = "";
  for (const line of events.split("\n")) {
    if (line.trim() === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    const event = parsed as { type?: string; message?: { role?: string; content?: unknown } };
    if (event.type !== "message_end" || event.message?.role !== "assistant") continue;
    const content = event.message.content;
    if (!Array.isArray(content)) continue;
    const text = content
      .filter((part): part is { type: string; text: string } => {
        const candidate = part as { type?: string; text?: unknown };
        return candidate.type === "text" && typeof candidate.text === "string";
      })
      .map((part) => part.text)
      .join("");
    if (text !== "") last = text;
  }
  return last;
}

function parseOutcome(text: string): { lane: Lane; reason: string } | undefined {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return undefined;
  }
  const candidate = parsed as { lane?: unknown; reason?: unknown };
  if (candidate.lane !== "take" && candidate.lane !== "leave") return undefined;
  const reason = typeof candidate.reason === "string" && candidate.reason.trim() !== "" ? candidate.reason.trim() : "(no reason)";
  return { lane: candidate.lane, reason };
}



export async function triage(
  config: Config,
  repo: CodeRepo,
  number: number,
  context: string,
): Promise<TriageOutcome> {
  const startedAt = Date.now();
  const logFile = path.join(config.paths.logs, `triage-${number}.jsonl`);
  const detail = await loadIssueDetail(repo.upstream, number);
  const prompt = buildPrompt(repo, context, detail, number);

  let stdout: string;
  try {
    stdout = await runTriageAgent(prompt, logFile, config.triageTimeoutMs, config.triageModel);
  } catch (error) {
    const timeout = (error as { timedOut?: boolean }).timedOut === true;
    log.warn("triage call failed", { number, timeout });
    return { lane: "leave", reason: "triage call failed", durationMs: Date.now() - startedAt, fallback: timeout ? "timeout" : "pi-error" };
  }

  const outcome = parseOutcome(extractText(stdout));
  if (outcome === undefined) {
    log.warn("triage output unparseable", { number, log: logFile });
    return { lane: "leave", reason: "unparseable triage output", durationMs: Date.now() - startedAt, fallback: "unparseable" };
  }

  return { ...outcome, durationMs: Date.now() - startedAt };
}
