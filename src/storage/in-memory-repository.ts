import { randomUUID } from "node:crypto";
import type {
  DocumentInput,
  ExtractionRecord,
  ExtractionRepository,
  ModelUsage
} from "../domain/extraction.js";
import type {
  CompletedEvaluation,
  EvaluationRepository,
  EvaluationSummary
} from "../domain/evaluation.js";
import type { InvoiceExtraction } from "../domain/invoice.js";

export class InMemoryRepository implements ExtractionRepository, EvaluationRepository {
  private readonly extractions = new Map<string, ExtractionRecord>();
  private readonly externalIds = new Map<string, string>();
  private readonly evaluations = new Map<string, EvaluationSummary>();

  async ping(): Promise<void> {}

  async createPending(
    input: DocumentInput,
    sha256: string
  ): Promise<{ created: boolean; record: ExtractionRecord }> {
    if (input.externalId) {
      const existingId = this.externalIds.get(input.externalId);
      const existing = existingId ? this.extractions.get(existingId) : undefined;
      if (existing) return { created: false, record: structuredClone(existing) };
    }
    const now = new Date();
    const record: ExtractionRecord = {
      id: randomUUID(),
      externalId: input.externalId ?? null,
      fileName: input.fileName,
      mediaType: input.mediaType,
      sha256,
      status: "pending",
      attemptCount: 0,
      model: null,
      result: null,
      error: null,
      usage: null,
      latencyMs: null,
      createdAt: now,
      updatedAt: now
    };
    this.extractions.set(record.id, record);
    if (input.externalId) this.externalIds.set(input.externalId, record.id);
    return { created: true, record: structuredClone(record) };
  }

  async complete(
    id: string,
    update: {
      attemptCount: number;
      latencyMs: number;
      model: string;
      result: InvoiceExtraction;
      usage: ModelUsage;
    }
  ): Promise<ExtractionRecord> {
    const current = this.requireExtraction(id);
    const record: ExtractionRecord = {
      ...current,
      status: "completed",
      ...update,
      updatedAt: new Date()
    };
    this.extractions.set(id, record);
    return structuredClone(record);
  }

  async fail(
    id: string,
    update: { attemptCount: number; code: string; latencyMs: number; message: string }
  ): Promise<ExtractionRecord> {
    const current = this.requireExtraction(id);
    const record: ExtractionRecord = {
      ...current,
      status: "failed",
      attemptCount: update.attemptCount,
      error: { code: update.code, message: update.message },
      latencyMs: update.latencyMs,
      updatedAt: new Date()
    };
    this.extractions.set(id, record);
    return structuredClone(record);
  }

  async findById(id: string): Promise<ExtractionRecord | null> {
    const record = this.extractions.get(id);
    return record ? structuredClone(record) : null;
  }

  async createEvaluation(input: {
    datasetSize: number;
    model: string;
    name: string;
    provider: string;
  }): Promise<EvaluationSummary> {
    const summary: EvaluationSummary = {
      id: randomUUID(),
      ...input,
      status: "running",
      fieldAccuracy: null,
      documentExactMatch: null,
      fields: [],
      startedAt: new Date(),
      completedAt: null
    };
    this.evaluations.set(summary.id, summary);
    return structuredClone(summary);
  }

  async completeEvaluation(id: string, result: CompletedEvaluation): Promise<EvaluationSummary> {
    const current = this.evaluations.get(id);
    if (!current) throw new Error(`Evaluation ${id} was not found`);
    const summary: EvaluationSummary = {
      ...current,
      status: "completed",
      fieldAccuracy: result.fieldAccuracy,
      documentExactMatch: result.documentExactMatch,
      fields: result.fields,
      completedAt: new Date()
    };
    this.evaluations.set(id, summary);
    return structuredClone(summary);
  }

  async findEvaluationById(id: string): Promise<EvaluationSummary | null> {
    const summary = this.evaluations.get(id);
    return summary ? structuredClone(summary) : null;
  }

  async findLatestEvaluation(): Promise<EvaluationSummary | null> {
    const completed = [...this.evaluations.values()]
      .filter((evaluation) => evaluation.status === "completed")
      .sort(
        (left, right) => (right.completedAt?.getTime() ?? 0) - (left.completedAt?.getTime() ?? 0)
      );
    return completed[0] ? structuredClone(completed[0]) : null;
  }

  private requireExtraction(id: string): ExtractionRecord {
    const record = this.extractions.get(id);
    if (!record) throw new Error(`Extraction ${id} was not found`);
    return record;
  }
}
