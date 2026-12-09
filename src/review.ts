import type { CodeRepo } from "./model/code-repo.ts";
import { scopedPath } from "./model/code-repo.ts";
import type { Feedback, ReviewState } from "./model/feedback.ts";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { extractJson, runAgent } from "./infra/agent.ts";
import type { Config } from "./config.ts";
import { gh, ghJson } from "./infra/gh.ts";
import type { Worktree } from "./infra/workspace.ts";
import { logger } from "./infra/log.ts";

const log = logger("review");

type RawInline = { id: number; user: { login: string }; body: string; path: string; line: number | null; created_at: string };
type RawIssue = { id: number; user: { login: string }; body: string; created_at: string };
type RawReview = { id: number; user: { login: string }; body: string; state: string; submitted_at: string | null };

/** Translate GitHub's review vocabulary into ours at the boundary; anything else is `other`. */
function toReviewState(state: string): ReviewState {
  if (state === "APPROVED") return "approved";
  if (state === "CHANGES_REQUESTED") return "changes_requested";
  if (state === "COMMENTED") return "commented";
  return "other";
}

export async function fetchFeedback(
  repo: CodeRepo,
  pr: number,
  botLogin: string,
): Promise<Feedback[]> {
  const [inline, issueComments, reviews] = await Promise.all([
    ghJson<RawInline[]>(["api", `repos/${repo.upstream}/pulls/${pr}/comments?per_page=100`]).catch(
      () => [] as RawInline[],
    ),
    ghJson<RawIssue[]>(["api", `repos/${repo.upstream}/issues/${pr}/comments?per_page=100`]).catch(
      () => [] as RawIssue[],
    ),
    ghJson<RawReview[]>(["api", `repos/${repo.upstream}/pulls/${pr}/reviews?per_page=100`]).catch(() => [] as RawReview[]),
  ]);

  const items: Feedback[] = [
    // Inline coordinates are prompt-rendering metadata, not domain facts: fold them into the body here.
    ...inline.map((item) => ({ id: item.id, kind: "inline" as const, author: item.user.login, body: `[${item.path}:${String(item.line ?? "?")}] ${item.body ?? ""}` })),
    ...issueComments.map((item) => ({ id: item.id, kind: "issue" as const, author: item.user.login, body: item.body ?? "" })),
    ...reviews
      .filter((item) => item.submitted_at !== null)
      .map((item) => ({ id: item.id, kind: "review" as const, author: item.user.login, body: item.body ?? "", reviewState: toReviewState(item.state) })),
  ];

  return items.filter((item) => item.author !== botLogin);
}

const SYSTEM = `You are responding to review feedback on a pull request you opened. Work only inside the current directory.

Rules:
- Address every point that asks for a code change; make the change, do not just describe it.
- Commit with a message referencing what you changed. Never push, never force-push, never rebase.
- For each point write one short reply. Use the literal token {{commit}} wherever you refer to your fix commit.

When you finish, write JSON to the path below:
{"status":"done","summary":"what you changed","replies":[{"id":<comment id>,"body":"reply text"}]}
or
{"status":"stuck","summary":"what you tried","stuckReason":"what blocked you","replies":[]}`;

function buildPrompt(repo: CodeRepo, pr: number, feedback: Feedback[], resultPath: string): string {
  const rendered = feedback
    .map((item, index) => {
      const where = item.kind === "review" ? `review, ${item.reviewState ?? "?"}` : item.kind;
      return `--- feedback ${index + 1} (${where}) id=${item.id}\n${item.body.trim() || "(no text)"}`;
    })
    .join("\n\n");

  return [
    SYSTEM,
    "",
    `CodeRepo: ${repo.upstream}`,
    `Pull request: #${pr}`,
    `Result file: ${resultPath}`,
    "",
    "## New feedback",
    rendered,
  ].join("\n");
}

export type ReviewOutcome = { status: "done" | "stuck"; summary: string; replies: { id: number; body: string }[] };

export async function runReview(
  config: Config,
  repo: CodeRepo,
  pr: number,
  feedback: Feedback[],
  worktree: Worktree,
): Promise<ReviewOutcome> {
  const resultPath = scopedPath(path.join(config.paths.root, "results"), repo.upstream, `pr-${pr}-review.json`);
  mkdirSync(path.dirname(resultPath), { recursive: true });
  const logFile = scopedPath(config.paths.logs, repo.upstream, `review-${pr}.jsonl`);
  mkdirSync(path.dirname(logFile), { recursive: true });

  try {
    const run = await runAgent(buildPrompt(repo, pr, feedback, resultPath), worktree.dir, logFile, config.executeTimeoutMs);
    void run;
  } catch (error) {
    log.warn("review run failed", { pr, error: (error as Error).message });
    return { status: "stuck", summary: "", replies: [] };
  }

  let parsed: { status?: string; summary?: string; replies?: { id?: number; body?: string }[] } | undefined;
  try {
    parsed = extractJson<typeof parsed>(readFileSync(resultPath, "utf8"));
  } catch {
    parsed = undefined;
  }

  const replies = (parsed?.replies ?? [])
    .filter((reply): reply is { id: number; body: string } => typeof reply.id === "number" && typeof reply.body === "string")
    .map((reply) => ({ id: reply.id, body: reply.body }));

  if (parsed?.status !== "done") {
    return { status: "stuck", summary: parsed?.summary ?? "review run produced no result", replies };
  }
  return { status: "done", summary: parsed.summary ?? "", replies };
}

export async function postReplies(
  repo: CodeRepo,
  pr: number,
  replies: { id: number; body: string }[],
  feedback: Feedback[],
  commitToken: string,
): Promise<number[]> {
  const posted: number[] = [];
  for (const reply of replies) {
    const source = feedback.find((item) => item.id === reply.id);
    const body = reply.body.replaceAll("{{commit}}", commitToken);
    try {
      if (source?.kind === "inline") {
        await gh(["api", "-X", "POST", `repos/${repo.upstream}/pulls/${pr}/comments/${reply.id}/replies`, "-f", `body=${body}`]);
      } else {
        const target = source?.kind === "issue" ? pr : pr;
        await gh(["api", "-X", "POST", `repos/${repo.upstream}/issues/${target}/comments`, "-f", `body=${body}`]);
      }
      posted.push(reply.id);
    } catch (error) {
      log.warn("reply failed", { pr, comment: reply.id, error: (error as Error).message.slice(0, 200) });
    }
  }
  return posted;
}

export function appendReviewLog(config: Config, pr: number, payload: unknown): void {
  appendFileSync(path.join(config.paths.logs, "review-events.jsonl"), JSON.stringify({ at: new Date().toISOString(), pr, payload }) + "\n");
}
