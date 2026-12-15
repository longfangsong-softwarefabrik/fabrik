/**
 * Work：Factory 对某条 issue 的全部记录与状态。
 *
 * The state machine lives here. `editing_pr` is the only slot-holding state; a
 * slot service decides capacity and then asks this object to move.
 */
export type State = "queued" | "editing_pr" | "waiting_for_ci" | "waiting_for_review" | "need_clarify" | "done";

/** How many Clarification requests a Work may receive before it is considered too big. */
export const MAX_CLARIFICATION_ROUNDS = 3;

/** Legal edges. `done` is terminal: nothing leaves it. */
const ALLOWED: Record<State, readonly State[]> = {
  queued: ["editing_pr", "done"],
  editing_pr: ["queued", "waiting_for_ci", "waiting_for_review", "need_clarify", "done"],
  waiting_for_ci: ["editing_pr", "waiting_for_review", "done"],
  waiting_for_review: ["editing_pr", "done"],
  need_clarify: ["queued", "done"],
  done: [],
};

export class Work {
  readonly upstream: string;
  readonly issueNumber: number;

  #state: State;
  #pr: number | undefined;
  #handledFeedbackIds: number[];
  #handledClarificationIds: number[];
  #clarificationRounds: number;

  constructor(
    upstream: string,
    issueNumber: number,
    state: State,
    pr?: number,
    handledFeedbackIds?: number[],
    clarificationRounds = 0,
    handledClarificationIds?: number[],
  ) {
    this.upstream = upstream;
    this.issueNumber = issueNumber;
    this.#state = state;
    this.#pr = pr;
    this.#handledFeedbackIds = handledFeedbackIds ?? [];
    this.#clarificationRounds = clarificationRounds;
    this.#handledClarificationIds = handledClarificationIds ?? [];
  }

  get state(): State {
    return this.#state;
  }

  get pr(): number | undefined {
    return this.#pr;
  }

  /** The pull request opened for this work; writable once, and only while working on it. */
  set pr(pr: number) {
    if (this.#state !== "editing_pr") throw new Error(`no pull request can be recorded in ${this.#state}`);
    if (this.#pr !== undefined) throw new Error(`pull request #${this.#pr} is already recorded`);
    this.#pr = pr;
  }

  /** Ids of the Feedback already dealt with; never rewritten, only added to. */
  get handledFeedbackIds(): readonly number[] {
    return this.#handledFeedbackIds;
  }

  transitionTo(next: State): void {
    if (!ALLOWED[this.#state].includes(next)) throw new Error(`work cannot go ${this.#state} -> ${next}`);
    this.#state = next;
  }

  addHandledFeedback(feedbackIds: number[]): void {
    this.#handledFeedbackIds = [...new Set([...this.#handledFeedbackIds, ...feedbackIds])];
  }

  /** Number of Clarification requests already made for this work; > 0 is the internal "asked for clarification" marker. */
  get clarificationRounds(): number {
    return this.#clarificationRounds;
  }

  /** Clarification ids already accounted for when the last Clarification request was made; never rewritten, only added to. */
  get handledClarificationIds(): readonly number[] {
    return this.#handledClarificationIds;
  }

  /** Records one Clarification request and marks the issue author's comments seen before it as handled. */
  addHandledClarifications(clarificationIds: number[]): void {
    this.#clarificationRounds += 1;
    this.#handledClarificationIds = [...new Set([...this.#handledClarificationIds, ...clarificationIds])];
  }
}

export function branchName(issueNumber: number): string {
  return `fabrik/issue-${issueNumber}`;
}

/** An issue as far as eligibility is concerned; translated from the tracker at the boundary. */
export type IssueFacts = {
  assigneeCount: number;
  labelNames: readonly string[];
  createdAt: string;
};

const SKIP_LABELS = new Set(["question"]);

/** Why an issue does not become a Work; undefined means it is eligible. */
export function rejectionReason(issue: IssueFacts, addedAt: string | undefined): string | undefined {
  if (issue.assigneeCount > 0) return "assigned";
  if (issue.labelNames.some((name) => SKIP_LABELS.has(name.toLowerCase()))) return "question-label";
  // The query already cuts at day granularity; this settles the boundary day.
  if (addedAt !== undefined && issue.createdAt <= addedAt) return "before-added";
  return undefined;
}
