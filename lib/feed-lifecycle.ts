/** A deadline bounds the result, while drain retains ownership of started I/O. */
export class FeedScope {
  readonly controller = new AbortController();
  readonly signal = this.controller.signal;
  private stopped: Error | undefined;
  private readonly pending = new Set<Promise<unknown>>();
  private readonly cleanups: (() => void)[] = [];
  constructor(readonly deadlineAt: number, private readonly timeoutError: () => Error) {}
  check() {
    if (!this.stopped && Date.now() >= this.deadlineAt) this.stop(this.timeoutError());
    if (this.stopped) throw this.stopped;
  }
  stop(error: Error) {
    if (this.stopped) return;
    this.stopped = error;
    this.controller.abort(error);
  }
  own<T>(promise: Promise<T>): Promise<T> {
    this.pending.add(promise);
    // Attach both handlers immediately, including for late non-cancelable reads.
    void promise.then(() => this.pending.delete(promise), () => this.pending.delete(promise));
    return promise;
  }
  async run<T>(start: () => Promise<T>): Promise<T> {
    this.check();
    const value = await this.own(start());
    this.check();
    return value;
  }
  afterDrain(cleanup: () => void) { this.cleanups.push(cleanup); }
  async drain() {
    while (this.pending.size) await Promise.allSettled([...this.pending]);
    for (const cleanup of this.cleanups) cleanup();
  }
}

export type FeedJob<T> = { result: Promise<T>; drain: Promise<void> };
export function createFeedJob<T>(durationMs: number, timeoutError: () => Error,
  run: (scope: FeedScope) => Promise<T>, signal?: AbortSignal): FeedJob<T> {
  const scope = new FeedScope(Date.now() + durationMs, timeoutError);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rejectStopped: (reason: Error) => void = () => {};
  const stopped = new Promise<never>((_resolve, reject) => { rejectStopped = reject; });
  const stop = (error: Error) => { scope.stop(error); rejectStopped(error); };
  const abort = () => { const error = new Error('Feed request canceled'); error.name = 'AbortError'; stop(error); };
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  else timer = setTimeout(() => stop(timeoutError()), durationMs);
  const work = Promise.resolve().then(() => { scope.check(); return run(scope); });
  const result = Promise.race([work, stopped]).then(value => { scope.check(); return value; }).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    // No continuation detached by an inner timeout may start fresh work.
    scope.stop(timeoutError());
  });
  const drain = work.then(() => undefined, () => undefined).then(() => scope.drain());
  return { result, drain };
}
