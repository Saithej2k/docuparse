import type { Invoice } from "./invoice.js";

export type EvaluationStatus = "running" | "completed" | "failed";

export interface FieldMetric {
  accuracy: number;
  correct: number;
  field: string;
  total: number;
}

export interface DocumentEvaluation {
  correctFields: number;
  documentId: string;
  error: string | null;
  exactMatch: boolean;
  expected: Invoice;
  prediction: Invoice | null;
  totalFields: number;
}

export interface EvaluationSummary {
  completedAt: Date | null;
  datasetSize: number;
  documentExactMatch: number | null;
  fieldAccuracy: number | null;
  fields: FieldMetric[];
  id: string;
  model: string;
  name: string;
  provider: string;
  startedAt: Date;
  status: EvaluationStatus;
}

export interface CompletedEvaluation {
  documentExactMatch: number;
  documents: DocumentEvaluation[];
  fieldAccuracy: number;
  fields: FieldMetric[];
}

export interface EvaluationRepository {
  completeEvaluation(id: string, result: CompletedEvaluation): Promise<EvaluationSummary>;
  createEvaluation(input: {
    datasetSize: number;
    model: string;
    name: string;
    provider: string;
  }): Promise<EvaluationSummary>;
  findEvaluationById(id: string): Promise<EvaluationSummary | null>;
  findLatestEvaluation(): Promise<EvaluationSummary | null>;
}
