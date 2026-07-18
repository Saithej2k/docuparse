import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "pg";
import { createPool } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { PostgresRepository } from "../src/db/postgres-repository.js";
import { sampleExtractorResult, sampleInvoice } from "./fixtures.js";

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("PostgresRepository", () => {
  let pool: Pool;
  let repository: PostgresRepository;

  beforeAll(async () => {
    await migrate(databaseUrl!);
    pool = createPool(databaseUrl!);
    repository = new PostgresRepository(pool);
    await pool.query(
      "TRUNCATE evaluation_documents, evaluation_field_metrics, evaluation_runs, extractions CASCADE"
    );
  });

  afterAll(async () => pool?.end());

  it("persists extraction lifecycle and idempotency", async () => {
    const document = {
      data: Buffer.from("invoice"),
      fileName: "invoice.txt",
      mediaType: "text/plain" as const,
      externalId: "postgres-1"
    };
    const pending = await repository.createPending(document, "a".repeat(64));
    const duplicate = await repository.createPending(document, "a".repeat(64));
    expect(pending.created).toBe(true);
    expect(duplicate).toMatchObject({ created: false, record: { id: pending.record.id } });

    const completed = await repository.complete(pending.record.id, {
      attemptCount: 2,
      latencyMs: 42,
      model: sampleExtractorResult.model,
      result: {
        invoice: sampleExtractorResult.invoice,
        fieldConfidence: sampleExtractorResult.fieldConfidence,
        warnings: []
      },
      usage: sampleExtractorResult.usage
    });
    expect(completed).toMatchObject({ status: "completed", attemptCount: 2, latencyMs: 42 });
  });

  it("stores aggregate and per-field evaluation results", async () => {
    const run = await repository.createEvaluation({
      name: "integration",
      provider: "recorded",
      model: "reference",
      datasetSize: 1
    });
    await repository.completeEvaluation(run.id, {
      fieldAccuracy: 1,
      documentExactMatch: 1,
      fields: [{ field: "total", correct: 1, total: 1, accuracy: 1 }],
      documents: [
        {
          documentId: "invoice-1",
          correctFields: 1,
          totalFields: 1,
          exactMatch: true,
          expected: sampleInvoice,
          prediction: sampleInvoice,
          error: null
        }
      ]
    });

    const latest = await repository.findLatestEvaluation();
    expect(latest).toMatchObject({
      id: run.id,
      fieldAccuracy: 1,
      fields: [{ field: "total", accuracy: 1 }]
    });
  });
});
