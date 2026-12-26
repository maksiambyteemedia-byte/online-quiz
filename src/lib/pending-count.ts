/** Counts running tasks and lets a caller wait until none is left, up to a time limit. */
export class PendingCount {
  private count = 0;
  private waiters = new Set<() => void>();

  get busy(): boolean {
    return this.count > 0;
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    this.count += 1;
    try {
      return await task();
    } finally {
      this.count -= 1;
      if (this.count === 0) {
        for (const done of this.waiters) done();
        this.waiters.clear();
      }
    }
  }

  /** Resolves when nothing is running or after `timeoutMs`, whichever comes first. */
  async idle(timeoutMs: number): Promise<void> {
    if (!this.busy || timeoutMs <= 0) return;
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.waiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      this.waiters.add(done);
    });
  }
}
