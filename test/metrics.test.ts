import { describe, expect, it } from "vitest";
import { fieldsMatch, scorePredictions } from "../src/benchmark/metrics.js";
import { sampleInvoice } from "./fixtures.js";

describe("benchmark metrics", () => {
  it("normalizes text and uses a one-cent numeric tolerance", () => {
    expect(fieldsMatch("  NORTHSTAR   Office ", "northstar office")).toBe(true);
    expect(fieldsMatch(20, 20.01)).toBe(true);
    expect(fieldsMatch(20, 20.02)).toBe(false);
  });

  it("tracks aggregate and per-field accuracy", () => {
    const prediction = structuredClone(sampleInvoice);
    prediction.total = 109;
    const report = scorePredictions([
      { documentId: "invoice-1", expected: sampleInvoice, prediction },
      { documentId: "invoice-2", expected: sampleInvoice, prediction: sampleInvoice }
    ]);

    const total = report.fields.find((field) => field.field === "total");
    expect(total).toMatchObject({ correct: 1, total: 2, accuracy: 0.5 });
    expect(report.fieldAccuracy).toBeGreaterThan(0.98);
    expect(report.documentExactMatch).toBe(0.5);
  });
});
