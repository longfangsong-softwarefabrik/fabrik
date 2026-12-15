import type { State, Work } from "../model/work.ts";
import type { WorkRepository } from "../infra/sqlite-works.ts";
import type { Paths } from "../config.ts";
import { clearSession, sessionRef } from "../infra/session.ts";

/**
 * transition 与 save 必须成对出现：改了状态不落库，重启后就丢了。
 * 所有状态变更都走这里——slots.ts 的 claim/release 也不例外。
 * 进入 done 是 Work 的终结：它的 Session 随之结束，不保留。
 */
export function transition(paths: Paths, works: WorkRepository, work: Work, next: State): void {
  work.transitionTo(next);
  works.save(work);
  if (next === "done") clearSession(sessionRef(paths, work.upstream, work.issueNumber));
}
