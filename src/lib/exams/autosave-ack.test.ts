import { describe, expect, it } from "vitest";
import { applyRejections } from "./autosave-ack";

const rejected = [{ answerId: "q", error: "Not a number." }];

describe("applyRejections", () => {
  it("reports a refused answer and stops resending it", () => {
    expect(
      applyRejections({ rejected, sent: { q: 2 }, latest: { q: 2 }, acked: { q: 1 } }),
    ).toEqual({ acked: { q: 2 }, errors: { q: "Not a number." } });
  });

  it("keeps an answer corrected in the meantime unsent, without an error", () => {
    const result = applyRejections({
      rejected,
      sent: { q: 2 },
      latest: { q: 3 },
      acked: { q: 1 },
    });
    expect(result.acked.q).toBe(2); // below revision 3, so the correction is sent next
    expect(result.errors).toEqual({});
  });

  it("never lowers an acknowledged revision and leaves other answers alone", () => {
    const acked = { q: 5, other: 4 };
    const result = applyRejections({ rejected, sent: { q: 2 }, latest: { q: 5 }, acked });
    expect(result.acked).toEqual({ q: 5, other: 4 });
    expect(acked).toEqual({ q: 5, other: 4 });
  });
});
