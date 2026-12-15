import type { IssueDetail } from "../model/issue.ts";
import { gh, ghJson } from "./gh.ts";

const MAX_BODY_CHARS = 6000;
const MAX_COMMENTS = 20;
const MAX_COMMENT_CHARS = 800;

function truncate(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max)}\n…[truncated]`;
}

export async function loadIssueDetail(upstream: string, number: number): Promise<IssueDetail> {
  const raw = await ghJson<{ title: string; body: string; author: { login: string }; comments: { body: string }[] }>(
    ["issue", "view", String(number), "-R", upstream, "--json", "title,body,author,comments"],
  );
  return {
    author: raw.author.login,
    title: raw.title,
    body: truncate(raw.body ?? "", MAX_BODY_CHARS),
    comments: (raw.comments ?? []).slice(0, MAX_COMMENTS).map((c) => truncate(c.body ?? "", MAX_COMMENT_CHARS)),
  };
}

export type IssueComment = { id: number; author: string; body: string; createdAt: string };

/** Issue comments with their author and id, for spotting Clarification from the issue author. */
export async function listIssueComments(upstream: string, number: number): Promise<IssueComment[]> {
  const raw = await ghJson<{ id: number; user: { login: string }; body: string; created_at: string }[]>(
    ["api", `repos/${upstream}/issues/${number}/comments?per_page=100`],
  );
  return raw.map((comment) => ({
    id: comment.id,
    author: comment.user.login,
    body: comment.body ?? "",
    createdAt: comment.created_at,
  }));
}

/** Login of the issue author, used for @-mentioning in Clarification requests and reminders. */
export async function loadIssueAuthor(upstream: string, number: number): Promise<string> {
  return (await gh(["api", `repos/${upstream}/issues/${number}`, "--jq", ".user.login"])).trim();
}

/** Posts a comment on an issue; throws when GitHub rejects the request. */
export async function commentOnIssue(upstream: string, number: number, body: string): Promise<void> {
  await gh(["api", "-X", "POST", `repos/${upstream}/issues/${number}/comments`, "-f", `body=${body}`]);
}