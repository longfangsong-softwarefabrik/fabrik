import type { Feedback } from "./feedback.ts";

/** The pull request's lifecycle state; unknown means the probe failed and we could not see. Lowercase on purpose: this is our vocabulary, translated from GitHub's at the boundary. */
export type PrState = "open" | "merged" | "closed" | "unknown";

/** Whether CI has settled for the head commit. No time-window semantics: not green means keep waiting. */
export type CiState = "none" | "pending" | "green" | "red";

/**
 * PrSituation：一条 Work 自有 PR 此刻的外部现实全貌。只有事实，没有决定——
 * 下一步去哪由 policy 据此判定（尚未落地）。探测是只读的，本类型不携带任何副作用的痕迹。
 */
export type PrSituation = {
  pr: number;
  state: PrState;
  /** head commit 的 CI 是否已定局；探测以本地 worktree 的 HEAD 为锚点，读不到就报错，不存在探到一半的情况。 */
  ci: CiState;
  /** PR 还开着时，有人往我们的分支上推了 commit。是谁不重要，发接不接手才重要；who 只进 probe 日志。 */
  takenOver: boolean;
  /** 未处置且 actionable 的 review 意见。把噪音标记为 handled 是执行侧的事，不属于探测。 */
  pendingFeedback: Feedback[];
};
