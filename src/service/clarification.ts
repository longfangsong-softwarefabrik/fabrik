import type { CodeRepo } from "../model/code-repo.ts";
import { commentOnIssue } from "../infra/issues.ts";
import { logger } from "../infra/log.ts";
import type { ClarificationQuestion } from "./triage.ts";

const log = logger("clarification");

function renderDisclosure(botLogin: string): string {
  return `🤖 Commented by **${botLogin}**, an automated agent.`;
}

export function renderClarificationRequest(
  botLogin: string,
  author: string,
  questions: ClarificationQuestion[],
): string {
  const items = questions
    .map((item, index) => `${index + 1}. ${item.question}\n   → ${item.suggestion}`)
    .join("\n\n");
  return [`@${author}`, "", items, "", renderDisclosure(botLogin)].join("\n");
}

export function renderTooBigReminder(botLogin: string, author: string, reason: string): string {
  return [`@${author} Maybe too big to do by Fabrik — ${reason}`, "", renderDisclosure(botLogin)].join("\n");
}

async function postIssueCommentBestEffort(
  repo: CodeRepo,
  number: number,
  body: string,
  logMessage: string,
): Promise<boolean> {
  try {
    await commentOnIssue(repo.upstream, number, body);
    log.info(logMessage, { repo: repo.upstream, number });
    return true;
  } catch (error) {
    log.warn(`${logMessage} failed`, { repo: repo.upstream, number, error: (error as Error).message.slice(0, 200) });
    return false;
  }
}

/** Best-effort: a failed post is logged and never changes the Triage conclusion, and is not retried. */
export function postClarificationRequest(
  repo: CodeRepo,
  number: number,
  botLogin: string,
  author: string,
  questions: ClarificationQuestion[],
): Promise<boolean> {
  return postIssueCommentBestEffort(repo, number, renderClarificationRequest(botLogin, author, questions), "clarification request posted");
}

/** Best-effort, same contract as postClarificationRequest. */
export function postTooBigReminder(
  repo: CodeRepo,
  number: number,
  botLogin: string,
  author: string,
  reason: string,
): Promise<boolean> {
  return postIssueCommentBestEffort(repo, number, renderTooBigReminder(botLogin, author, reason), "too-big reminder posted");
}
