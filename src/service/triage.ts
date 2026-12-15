import type { CodeRepo } from "../model/code-repo.ts";
import { renderIssue, type IssueDetail } from "../model/issue.ts";
import path from "node:path";
import type { Paths } from "../config.ts";
import { runTriageAgent } from "../infra/agent.ts";
import { gh } from "../infra/gh.ts";
import { loadIssueDetail } from "../infra/issues.ts";
import { logger } from "../infra/log.ts";

const log = logger("triage");

export type Lane = "take" | "need-clarify" | "leave";

export type ClarificationQuestion = { question: string; suggestion: string };

export type TriageOutcome = {
  lane: Lane;
  reason: string;
  questions?: ClarificationQuestion[];
  durationMs: number;
  fallback?: "unparseable" | "timeout" | "pi-error";
};

const MAX_CONTEXT_CHARS = 4000;
const MAX_CLARIFICATION_QUESTIONS = 3;

const SYSTEM = `You triage GitHub issues for an autonomous coding agent.
Read the issue and decide exactly one lane.

take         - the big direction (what to do, scope, acceptance) is clear enough that the agent can produce
               a correct pull request. Implementation details (tool/dependency choice, file structure,
               naming, specific code) are for the agent to decide; do not require them to be specified.
need-clarify - not ruled out, but a piece of information only the issue author can give is missing, and
               once given the work could be taken. Ask only about the big direction; never ask the author
               to confirm implementation details.
leave        - anything else: too large, needs a design discussion, question-style issues, needs hardware
               or manual verification, already looks handled, or clearly not doable.

Rules:
- Prefer take over need-clarify when a reasonable default lets the agent proceed.
- Choose need-clarify only when the missing information only a human can give and would make the work doable.
- When unsure, choose leave.
- Judge two separate axes: how hard it is, and how completely its big direction is specified.
- Never invent facts about the repository.
- Write the reason, and every question and suggestion, in the same language as the issue.
- For need-clarify, ask at most ${MAX_CLARIFICATION_QUESTIONS} questions; each must have a suggested default answer.

Answer with one JSON object and nothing else:
{"lane":"take","reason":"one short sentence"}
{"lane":"leave","reason":"one short sentence"}
{"lane":"need-clarify","reason":"one short sentence","questions":[{"question":"...","suggestion":"..."}]}`;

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

function buildPrompt(repo: CodeRepo, context: string, detail: IssueDetail, number: number): string {
  return [SYSTEM, "", `CodeRepo: ${repo.upstream}`, "", context, "", renderIssue(number, detail)].join("\n");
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

function parseQuestions(value: unknown): ClarificationQuestion[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const questions = value
    .map((item): ClarificationQuestion | undefined => {
      const candidate = item as { question?: unknown; suggestion?: unknown };
      if (typeof candidate.question !== "string" || candidate.question.trim() === "") return undefined;
      if (typeof candidate.suggestion !== "string" || candidate.suggestion.trim() === "") return undefined;
      return { question: candidate.question.trim(), suggestion: candidate.suggestion.trim() };
    })
    .filter((item): item is ClarificationQuestion => item !== undefined)
    .slice(0, MAX_CLARIFICATION_QUESTIONS);
  return questions.length === 0 ? undefined : questions;
}

function parseOutcome(text: string): { lane: Lane; reason: string; questions?: ClarificationQuestion[] } | undefined {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return undefined;
  }
  const candidate = parsed as { lane?: unknown; reason?: unknown; questions?: unknown };
  if (candidate.lane !== "take" && candidate.lane !== "leave" && candidate.lane !== "need-clarify") return undefined;
  const reason = typeof candidate.reason === "string" && candidate.reason.trim() !== "" ? candidate.reason.trim() : "(no reason)";
  if (candidate.lane === "need-clarify") {
    const questions = parseQuestions(candidate.questions);
    if (questions === undefined) return undefined;
    return { lane: candidate.lane, reason, questions };
  }
  return { lane: candidate.lane, reason };
}



export async function triage(
  paths: Paths,
  triageTimeoutMs: number,
  repo: CodeRepo,
  number: number,
  context: string,
): Promise<TriageOutcome> {
  const startedAt = Date.now();
  const logFile = path.join(paths.logs, `triage-${number}.jsonl`);
  const detail = await loadIssueDetail(repo.upstream, number);
  const prompt = buildPrompt(repo, context, detail, number);

  let stdout: string;
  try {
    stdout = await runTriageAgent(prompt, logFile, triageTimeoutMs);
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
