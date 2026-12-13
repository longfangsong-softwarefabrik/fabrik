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
  const raw = await ghJson<{ title: string; body: string; comments: { body: string }[] }>(
    ["issue", "view", String(number), "-R", upstream, "--json", "title,body,comments"],
  );
  return {
    title: raw.title,
    body: truncate(raw.body ?? "", MAX_BODY_CHARS),
    comments: (raw.comments ?? []).slice(0, MAX_COMMENTS).map((c) => truncate(c.body ?? "", MAX_COMMENT_CHARS)),
  };
}