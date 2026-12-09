/**
 * Feedback：人类在我们自有 PR 上留下的意见，只来自三处：行内 review comment、
 * PR conversation comment、已提交的 review。Factory 自己写的不算。
 *
 * 纯领域概念与规则：什么算一条 Feedback、什么算 actionable，都在这里；
 * 抓取与回复的 I/O 在应用层（review.ts）。
 */

export type FeedbackKind = "inline" | "issue" | "review";

/**
 * Our vocabulary for a submitted review's stance, translated from GitHub's at the
 * boundary. `other` is honest about states we do not model (PENDING, DISMISSED,
 * anything new): unknown never masquerades as known.
 */
export type ReviewState = "approved" | "changes_requested" | "commented" | "other";

export type Feedback = {
  id: number;
  kind: FeedbackKind;
  author: string;
  /** The comment text. For inline comments the file:line coordinate is folded in at the boundary, e.g. `[src/foo.ts:42] ...`. */
  body: string;
  reviewState?: ReviewState;
};

const ACK = /^(lgtm|looks good( to me)?|thanks|thank you|nice|great|ok|\+1|ship it)\b/i;

function isActionable(item: Feedback): boolean {
  const body = item.body.trim();
  if (body === "") return item.reviewState === "changes_requested";
  if (ACK.test(body) && body.length < 40) return false;
  if (item.kind === "review" && item.reviewState === "approved" && body.length < 20) return false;
  return body.length >= 12 || item.reviewState === "changes_requested";
}

/** Noise never reaches the policy: only actionable feedback is worth a move. */
export function actionable(feedback: Feedback[]): Feedback[] {
  return feedback.filter(isActionable);
}