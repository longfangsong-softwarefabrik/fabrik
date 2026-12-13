/** Fire-and-forget bookkeeping: track a task so shutdown can wait for it. */
export function launch(inFlight: Set<Promise<void>>, task: () => Promise<void>): void {
  const promise = task().finally(() => inFlight.delete(promise));
  inFlight.add(promise);
}