import { describe, expect, it } from "vitest";
import { PendingCount } from "./pending-count";

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("PendingCount", () => {
  it("waits for every running task", async () => {
    const pending = new PendingCount();
    const a = deferred();
    const b = deferred();
    void pending.run(() => a.promise);
    void pending.run(() => b.promise);
    let idle = false;
    const waiting = pending.idle(5000).then(() => (idle = true));
    a.resolve();
    await new Promise((r) => setTimeout(r, 5));
    expect(idle).toBe(false);
    b.resolve();
    await waiting;
    expect(pending.busy).toBe(false);
  });

  it("is idle again after a failed task", async () => {
    const pending = new PendingCount();
    await expect(pending.run(() => Promise.reject(new Error("offline")))).rejects.toThrow();
    expect(pending.busy).toBe(false);
  });

  it("stops waiting at the time limit", async () => {
    const pending = new PendingCount();
    void pending.run(() => new Promise(() => {}));
    await pending.idle(10);
    expect(pending.busy).toBe(true);
  });
});
