export interface RetryOptions {
  baseDelayMs: number;
  isRetryable(error: unknown): boolean;
  maxAttempts: number;
  onRetry?(error: unknown, nextAttempt: number): void;
  sleep?(milliseconds: number): Promise<void>;
}

export interface RetryResult<T> {
  attempts: number;
  value: T;
}

const defaultSleep = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

export async function withRetry<T>(
  operation: () => Promise<T>,
  options: RetryOptions
): Promise<RetryResult<T>> {
  const sleep = options.sleep ?? defaultSleep;
  let attempt = 0;

  while (attempt < options.maxAttempts) {
    attempt += 1;
    try {
      return { attempts: attempt, value: await operation() };
    } catch (error) {
      if (attempt >= options.maxAttempts || !options.isRetryable(error)) {
        throw Object.assign(error instanceof Error ? error : new Error(String(error)), {
          attempts: attempt
        });
      }
      options.onRetry?.(error, attempt + 1);
      const exponential = options.baseDelayMs * 2 ** (attempt - 1);
      const jitter = Math.floor(exponential * 0.2 * Math.random());
      await sleep(exponential + jitter);
    }
  }

  throw new Error("Retry loop exited unexpectedly");
}

export function isTransientError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const status = "status" in error && typeof error.status === "number" ? error.status : undefined;
  return (
    status === 408 || status === 409 || status === 429 || (status !== undefined && status >= 500)
  );
}
