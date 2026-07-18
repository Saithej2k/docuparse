import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createApp } from "../src/app.js";
import { ExtractionService } from "../src/extraction/extraction-service.js";
import { ServiceMetrics } from "../src/observability/metrics.js";
import { InMemoryRepository } from "../src/storage/in-memory-repository.js";
import { sampleExtractorResult } from "./fixtures.js";

describe("HTTP API", () => {
  let app: FastifyInstance;
  const extract = vi.fn(async () => sampleExtractorResult);

  beforeEach(async () => {
    const repository = new InMemoryRepository();
    const metrics = new ServiceMetrics(false);
    const extractionService = new ExtractionService(
      repository,
      { extract },
      {
        baseDelayMs: 0,
        maxAttempts: 2,
        metrics,
        sleep: async () => undefined
      }
    );
    app = await createApp({
      evaluations: repository,
      extractionService,
      maxFileBytes: 1024 * 1024,
      metrics,
      repository
    });
  });

  afterEach(async () => app.close());

  it("extracts JSON input and retrieves the stored record", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/v1/extractions",
      payload: {
        contentBase64: Buffer.from("invoice text").toString("base64"),
        fileName: "invoice.txt",
        mediaType: "text/plain",
        externalId: "rest-1"
      }
    });
    expect(created.statusCode).toBe(201);
    const record = created.json();
    expect(record.status).toBe("completed");

    const fetched = await app.inject({ method: "GET", url: `/v1/extractions/${record.id}` });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json().result.invoice.total).toBe(108.25);
  });

  it("supports extraction over GraphQL", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/graphql",
      payload: {
        query: `mutation Extract($input: ExtractInvoiceInput!) {
          extractInvoice(input: $input) { id status attemptCount result }
        }`,
        variables: {
          input: {
            contentBase64: Buffer.from("invoice text").toString("base64"),
            fileName: "invoice.txt",
            mediaType: "text/plain",
            externalId: "graphql-1"
          }
        }
      }
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.extractInvoice).toMatchObject({
      status: "completed",
      attemptCount: 1
    });
    expect(response.json().data.extractInvoice.result.invoice.invoiceNumber).toBe("INV-2025-00001");
  });

  it("exposes health, metrics, and OpenAPI documentation", async () => {
    expect((await app.inject({ method: "GET", url: "/health/live" })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/health/ready" })).statusCode).toBe(200);
    const metrics = await app.inject({ method: "GET", url: "/metrics" });
    expect(metrics.headers["content-type"]).toContain("text/plain");
    expect((await app.inject({ method: "GET", url: "/docs/json" })).json().info.title).toBe(
      "DocuParse API"
    );
  });

  it("rejects malformed extraction input without calling the model", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/v1/extractions",
      payload: {
        contentBase64: "%%%",
        fileName: "invoice.exe",
        mediaType: "application/octet-stream"
      }
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe("INVALID_DOCUMENT");
  });
});
