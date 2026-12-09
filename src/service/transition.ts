import type { State, Work } from "../model/work.ts";
import type { WorkRepository } from "../infra/sqlite-works.ts";

/**
 * transition 与 save 必须成对出现：改了状态不落库，重启后就丢了。
 * 所有状态变更都走这里——slots.ts 的 claim/release 也不例外。
 */
export function transition(works: WorkRepository, work: Work, next: State): void {
  work.transitionTo(next);
  works.save(work);
}