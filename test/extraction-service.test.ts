import { describe, expect, it, vi } from "vitest";
import type { InvoiceExtractor } from "../src/domain/extraction.js";
import { ExtractionFailedError } from "../src/domain/errors.js";
import { ExtractionService } from "../src/extraction/extraction-service.js";
import { ServiceMetrics } from "../src/observability/metrics.js";
import { InMemoryRepository } from "../src/storage/in-memory-repository.js";
import { sampleExtractorResult } from "./fixtures.js";

const document = {
  data: Buffer.from("invoice text"),
  fileName: "invoice.txt",
  mediaType: "text/plain" as const,
  externalId: "accounting-42"
};

function service(repository: InMemoryRepository, extractor: InvoiceExtractor) {
  return new ExtractionService(repository, extractor, {
    maxAttempts: 3,
    baseDelayMs: 0,
    metrics: new ServiceMetrics(false),
    sleep: async () => undefined
  });
}

describe("ExtractionService", () => {
  it("validates, persists, and returns successful model output", async () => {
    const repository = new InMemoryRepository();
    const extract = vi.fn(async () => sampleExtractorResult);
    const record = await service(repository, { extract }).extract(document);

    expect(record.status).toBe("completed");
    expect(record.result?.invoice.invoiceNumber).toBe("INV-2025-00001");
    expect(record.sha256).toHaveLength(64);
    expect(record.attemptCount).toBe(1);
    expect(record.usage).toEqual({ inputTokens: 125, outputTokens: 80 });
  });

  it("uses externalId as an idempotency key", async () => {
    const repository = new InMemoryRepository();
    const extract = vi.fn(async () => sampleExtractorResult);
    const extractionService = service(repository, { extract });

    const first = await extractionService.extract(document);
    const second = await extractionService.extract(document);

    expect(second.id).toBe(first.id);
    expect(extract).toHaveBeenCalledOnce();
  });

  it("retries upstream failures and stores the final attempt count", async () => {
    const repository = new InMemoryRepository();
    const extract = vi
      .fn<InvoiceExtractor["extract"]>()
      .mockRejectedValueOnce(Object.assign(new Error("busy"), { status: 503 }))
      .mockResolvedValue(sampleExtractorResult);

    const record = await service(repository, { extract }).extract({
      ...document,
      externalId: "retry-1"
    });

    expect(record.attemptCount).toBe(2);
    expect(extract).toHaveBeenCalledTimes(2);
  });

  it("stores a safe failure and returns the extraction ID", async () => {
    const repository = new InMemoryRepository();
    const extract = vi.fn(async () => {
      throw Object.assign(new Error("secret upstream detail"), { status: 400 });
    });
    const extractionService = service(repository, { extract });

    let failure: ExtractionFailedError | undefined;
    try {
      await extractionService.extract({ ...document, externalId: "failure-1" });
    } catch (error) {
      failure = error as ExtractionFailedError;
    }

    expect(failure).toBeInstanceOf(ExtractionFailedError);
    const stored = await repository.findById(failure!.extractionId);
    expect(stored?.status).toBe("failed");
    expect(stored?.error).toEqual({
      code: "EXTRACTION_ERROR",
      message: "Upstream model request failed with status 400"
    });
  });
});
