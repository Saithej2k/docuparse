import { createHash } from "node:crypto";
import type {
  DocumentInput,
  ExtractionRecord,
  ExtractionRepository,
  InvoiceExtractor
} from "../domain/extraction.js";
import { ExtractionFailedError, ModelResponseError } from "../domain/errors.js";
import type { ServiceMetrics } from "../observability/metrics.js";
import { isTransientError, withRetry } from "./retry.js";

export interface ExtractionServiceOptions {
  baseDelayMs: number;
  maxAttempts: number;
  metrics: ServiceMetrics;
  onRetry?(error: unknown, nextAttempt: number): void;
  sleep?(milliseconds: number): Promise<void>;
}

function safeMessage(error: unknown): string {
  if (error instanceof ModelResponseError) return error.message;
  if (error instanceof Error && "status" in error && typeof error.status === "number") {
    return `Upstream model request failed with status ${error.status}`;
  }
  return "Unexpected extraction error";
}

function errorCode(error: unknown): string {
  if (error instanceof ModelResponseError) return "INVALID_MODEL_RESPONSE";
  if (isTransientError(error)) return "UPSTREAM_UNAVAILABLE";
  return "EXTRACTION_ERROR";
}

export class ExtractionService {
  constructor(
    private readonly repository: ExtractionRepository,
    private readonly extractor: InvoiceExtractor,
    private readonly options: ExtractionServiceOptions
  ) {}

  async extract(document: DocumentInput): Promise<ExtractionRecord> {
    const sha256 = createHash("sha256").update(document.data).digest("hex");
    const pending = await this.repository.createPending(document, sha256);
    if (!pending.created) return pending.record;

    const startedAt = performance.now();
    try {
      const execution = await withRetry(() => this.extractor.extract(document), {
        baseDelayMs: this.options.baseDelayMs,
        maxAttempts: this.options.maxAttempts,
        isRetryable: (error) => isTransientError(error) || error instanceof ModelResponseError,
        onRetry: (error, nextAttempt) => {
          this.options.metrics.retries.inc();
          this.options.onRetry?.(error, nextAttempt);
        },
        ...(this.options.sleep ? { sleep: this.options.sleep } : {})
      });
      const latencyMs = Math.round(performance.now() - startedAt);
      const { model, usage, ...result } = execution.value;
      const completed = await this.repository.complete(pending.record.id, {
        attemptCount: execution.attempts,
        latencyMs,
        model,
        result,
        usage
      });
      this.options.metrics.extractions.inc({ status: "completed" });
      this.options.metrics.extractionLatency.observe({ status: "completed" }, latencyMs / 1000);
      return completed;
    } catch (error) {
      const attempts =
        error instanceof Error && "attempts" in error && typeof error.attempts === "number"
          ? error.attempts
          : 1;
      const latencyMs = Math.round(performance.now() - startedAt);
      await this.repository.fail(pending.record.id, {
        attemptCount: attempts,
        code: errorCode(error),
        latencyMs,
        message: safeMessage(error)
      });
      this.options.metrics.extractions.inc({ status: "failed" });
      this.options.metrics.extractionLatency.observe({ status: "failed" }, latencyMs / 1000);
      throw new ExtractionFailedError(pending.record.id, error);
    }
  }

  getById(id: string): Promise<ExtractionRecord | null> {
    return this.repository.findById(id);
  }
}
