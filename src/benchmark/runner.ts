import type { Invoice } from "../domain/invoice.js";
import { scorePredictions } from "./metrics.js";
import type { BenchmarkCase } from "./types.js";

export type PredictionFunction = (row: BenchmarkCase) => Promise<Invoice>;

export async function runBenchmark(
  rows: BenchmarkCase[],
  predict: PredictionFunction,
  concurrency: number
) {
  const results: Array<{
    documentId: string;
    error?: string;
    expected: Invoice;
    prediction: Invoice | null;
  }> = new Array(rows.length);
  let cursor = 0;

  const worker = async () => {
    while (cursor < rows.length) {
      const index = cursor;
      cursor += 1;
      const row = rows[index];
      if (!row) continue;
      try {
        results[index] = {
          documentId: row.id,
          expected: row.expected,
          prediction: await predict(row)
        };
      } catch (error) {
        results[index] = {
          documentId: row.id,
          expected: row.expected,
          prediction: null,
          error: error instanceof Error ? error.message : String(error)
        };
      }
    }
  };

  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  return scorePredictions(results);
}
