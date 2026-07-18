import { describe, expect, it, vi } from "vitest";
import { isTransientError, withRetry } from "../src/extraction/retry.js";

describe("withRetry", () => {
  it("retries transient failures and returns the attempt count", async () => {
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(Object.assign(new Error("rate limited"), { status: 429 }))
      .mockRejectedValueOnce(Object.assign(new Error("unavailable"), { status: 503 }))
      .mockResolvedValue("ok");
    const sleep = vi.fn(async () => undefined);

    const result = await withRetry(operation, {
      maxAttempts: 3,
      baseDelayMs: 10,
      isRetryable: isTransientError,
      sleep
    });

    expect(result).toEqual({ attempts: 3, value: "ok" });
    expect(operation).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it("does not retry a permanent failure", async () => {
    const operation = vi.fn(async () => {
      throw Object.assign(new Error("bad request"), { status: 400 });
    });

    await expect(
      withRetry(operation, {
        maxAttempts: 3,
        baseDelayMs: 0,
        isRetryable: isTransientError
      })
    ).rejects.toMatchObject({ message: "bad request", attempts: 1 });
    expect(operation).toHaveBeenCalledOnce();
  });
});
