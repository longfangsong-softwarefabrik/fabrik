import { readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import type { Paths } from "../config.ts";
import { scopedPath } from "../model/code-repo.ts";

/** The Session of one Work: where pi keeps its conversation, and the session id inside it. */
export type SessionRef = { dir: string; id: string };

/** Deterministic storage location for the Session of one Work. */
export function sessionRef(paths: Paths, upstream: string, issueNumber: number): SessionRef {
  return {
    dir: scopedPath(paths.sessions, upstream, String(issueNumber)),
    id: `fabrik-issue-${issueNumber}`,
  };
}

/**
 * A Session is usable when its directory holds a readable pi session file for this Work,
 * created in this worktree. Anything else (missing, unreadable, wrong header, wrong cwd)
 * means it is unavailable and the next round degrades to a fresh one.
 */
export function sessionAvailable(ref: SessionRef, cwd: string): boolean {
  let files: string[];
  try {
    files = readdirSync(ref.dir).filter((file) => file.endsWith(".jsonl"));
  } catch {
    return false;
  }

  const resolvedCwd = path.resolve(cwd);
  for (const file of files) {
    try {
      const firstLine = readFileSync(path.join(ref.dir, file), "utf8").split("\n", 1)[0] ?? "";
      const header = JSON.parse(firstLine) as { type?: unknown; id?: unknown; cwd?: unknown };
      if (header.type !== "session" || header.id !== ref.id) continue;
      if (typeof header.cwd !== "string" || path.resolve(header.cwd) !== resolvedCwd) continue;
      return true;
    } catch {
      /* a corrupt file is just another unavailable session */
    }
  }
  return false;
}

/** Ends a Session: its storage is removed and not retained. */
export function clearSession(ref: SessionRef): void {
  rmSync(ref.dir, { recursive: true, force: true });
}
