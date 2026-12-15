/** An issue as the agents see it: title, body and comments, already truncated to prompt-sized limits. */
export type IssueDetail = { author: string; title: string; body: string; comments: string[] };

/** Renders an IssueDetail into the shared "Issue #N / body / ## Comments" block used by triage and execute prompts. */
export function renderIssue(number: number, detail: IssueDetail): string {
  const comments =
    detail.comments.length === 0
      ? "(no comments)"
      : detail.comments.map((body, index) => `--- comment ${index + 1} ---\n${body}`).join("\n");
  return [
    `Issue #${number}: ${detail.title}`,
    "",
    detail.body === "" ? "(empty body)" : detail.body,
    "",
    "## Comments",
    comments,
  ].join("\n");
}