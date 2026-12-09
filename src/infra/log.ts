import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

export type Logger = {
  info: (message: string, extra?: Record<string, unknown>) => void;
  warn: (message: string, extra?: Record<string, unknown>) => void;
  error: (message: string, extra?: Record<string, unknown>) => void;
};

type Level = "info" | "warn" | "error";

let logsDir: string | undefined;

/** Called once at bootstrap; everything logged before it only reaches the console. */
export function configureLogs(dir: string): void {
  mkdirSync(dir, { recursive: true });
  logsDir = dir;
}

/** A logger bound to one scope. The directory is resolved on every write, so this can be built at import time. */
export function logger(scope: string): Logger {
  const emit = (level: Level, message: string, extra?: Record<string, unknown>): void => {
    const at = new Date().toISOString();
    if (logsDir !== undefined) {
      appendFileSync(path.join(logsDir, `${scope}.log`), JSON.stringify({ at, level, scope, message, extra }) + "\n");
    }
    const line = extra === undefined ? message : `${message} ${JSON.stringify(extra)}`;
    (level === "error" ? process.stderr : process.stdout).write(
      `${at} ${level.toUpperCase().padEnd(5)} [${scope}] ${line}\n`,
    );
  };

  return {
    info: (message, extra) => emit("info", message, extra),
    warn: (message, extra) => emit("warn", message, extra),
    error: (message, extra) => emit("error", message, extra),
  };
}
