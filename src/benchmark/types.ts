import type { Invoice } from "../domain/invoice.js";

export interface BenchmarkCase {
  documentText: string;
  expected: Invoice;
  fileName: string;
  id: string;
  recordedPrediction: Invoice;
}

export interface BenchmarkReport {
  dataset: string;
  datasetSize: number;
  documentExactMatch: number;
  documents: Array<{
    correctFields: number;
    documentId: string;
    error: string | null;
    exactMatch: boolean;
    totalFields: number;
  }>;
  fieldAccuracy: number;
  fields: Array<{ accuracy: number; correct: number; field: string; total: number }>;
  generatedAt: string;
  model: string;
  provider: string;
}
