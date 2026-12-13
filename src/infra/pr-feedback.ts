import type { CodeRepo } from "../model/code-repo.ts";
import type { Feedback, ReviewState } from "../model/feedback.ts";
import { ghJson } from "./gh.ts";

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