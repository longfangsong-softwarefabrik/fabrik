import type { Config, Paths } from "../config.ts";
import type { State as WorkState, Work } from "../model/work.ts";
import type { WorkRepository } from "../infra/sqlite-works.ts";
import { transition } from "./transition.ts";

/** The only states a slot holder may be released into: not `editing_pr` (it still holds one) and not `queued` (requeuing is another road). */
export type ReleaseTo = "done" | "waiting_for_ci" | "waiting_for_review" | "need_clarify";

/**
 * Slots: how many works may run at once, and nothing else — not staleness, not
 * triage, not the repo. The queue order itself lives in `WorkRepository.queued()`.
 *
 * - `editing_pr` is the only slot-holding state; there is no second representation.
 * - Claiming never awaits, so concurrent ticks cannot over-admit between counting and writing.
 * - Every claimed slot must be released exactly once, from a finally block.
 * - Only `claimNext` decides who starts; nothing else walks the queue.
 */

/** States that may take a slot; `editing_pr` already holds one, `done` never does. */
const CLAIMABLE: ReadonlySet<WorkState> = new Set(["queued", "waiting_for_ci", "waiting_for_review"]);

/**
 * Claims a slot: on success the work becomes `editing_pr` and is persisted,
 * on capacity it changes nothing. Throws when the work was not claimable at all.
 */
export function claimSlot(paths: Paths, limits: Pick<Config, "maxGlobal" | "maxPerRepo">, workRepository: WorkRepository, work: Work): boolean {
  if (!CLAIMABLE.has(work.state)) throw new Error(`cannot claim a slot for a work in state ${work.state}`);

  const running = workRepository.byState("editing_pr");
  if (running.length >= limits.maxGlobal) return false;
  if (running.filter((other) => other.upstream === work.upstream).length >= limits.maxPerRepo) return false;

  transition(paths, workRepository, work, "editing_pr");
  return true;
}

/**
 * Claims slots down the queue until capacity runs out and returns what it got.
 * FIFO inside a repo; rotation between repos comes from `maxPerRepo`.
 */
export function claimNext(paths: Paths, limits: Pick<Config, "maxGlobal" | "maxPerRepo">, workRepository: WorkRepository): Work[] {
  const claimed: Work[] = [];

  for (const work of workRepository.queued()) {
    if (claimed.length >= limits.maxGlobal) break;
    if (!claimSlot(paths, limits, workRepository, work)) continue;
    claimed.push(work);
  }

  return claimed;
}

/**
 * Releases a held slot: the work must be holding one, and lands in `next`.
 * Releasing a work that holds nothing throws, which is the double-release assertion.
 */
export function releaseSlot(paths: Paths, workRepository: WorkRepository, work: Work, next: ReleaseTo): void {
  if (work.state !== "editing_pr") throw new Error(`the work holds no slot (state ${work.state})`);

  transition(paths, workRepository, work, next);
}
