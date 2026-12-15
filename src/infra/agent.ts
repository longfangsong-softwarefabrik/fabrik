import { runProcess } from "./spawn.ts";
import type { SessionRef } from "./session.ts";

export type AgentRun = { stdout: string; text: string };

const TOOLSET = "read,bash,edit,write";

/** Runs the pi coding agent with tools (for execute/review jobs), continuing the Work's Session when given. */
export function runAgent(
  prompt: string,
  cwd: string,
  logFile: string,
  timeoutMs: number,
  session?: SessionRef,
  tools: string = TOOLSET,
): Promise<AgentRun> {
  const sessionArgs =
    session === undefined ? ["--no-session"] : ["--session-dir", session.dir, "--session-id", session.id];
  return new Promise((resolve, reject) => {
    runProcess("pi", ["-p", "--mode", "json", ...sessionArgs, "--tools", tools, prompt], { cwd, timeoutMs, logFile })
      .then(({ code, stdout, stderr }) => {
        if (code !== 0) {
          reject(new Error(`agent exited ${String(code)}: ${stderr.trim().slice(0, 500)}`));
          return;
        }
        resolve({ stdout, text: lastAssistantText(stdout) });
      })
      .catch(reject);
  });
}

/** Runs the pi agent without tools (for triage — read-only judgment). */
export function runTriageAgent(
  prompt: string,
  logFile: string,
  timeoutMs: number,
): Promise<string> {
  const args = ["-p", "--mode", "json", "--no-tools", "--no-session", prompt];

  return new Promise((resolve, reject) => {
    runProcess("pi", args, { timeoutMs, logFile })
      .then(({ code, stdout, stderr }) => {
        if (code !== 0) {
          reject(new Error(`triage agent exited ${String(code)}: ${stderr.trim().slice(0, 500)}`));
          return;
        }
        resolve(stdout);
      })
      .catch(reject);
  });
}

export function lastAssistantText(events: string): string {
  let last = "";
  for (const line of events.split("\n")) {
    if (line.trim() === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    const event = parsed as { type?: string; message?: { role?: string; content?: unknown } };
    if (event.type !== "message_end" || event.message?.role !== "assistant") continue;
    const content = event.message.content;
    if (!Array.isArray(content)) continue;
    const text = content
      .filter((part): part is { type: string; text: string } => {
        const candidate = part as { type?: string; text?: unknown };
        return candidate.type === "text" && typeof candidate.text === "string";
      })
      .map((part) => part.text)
      .join("");
    if (text !== "") last = text;
  }
  return last;
}

export function extractJson<T>(text: string): T | undefined {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return undefined;
  try {
    return JSON.parse(text.slice(start, end + 1)) as T;
  } catch {
    return undefined;
  }
}