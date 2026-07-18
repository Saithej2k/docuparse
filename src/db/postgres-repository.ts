import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type {
  DocumentInput,
  ExtractionRecord,
  ExtractionRepository,
  ModelUsage
} from "../domain/extraction.js";
import type {
  CompletedEvaluation,
  EvaluationRepository,
  EvaluationSummary,
  FieldMetric
} from "../domain/evaluation.js";
import type { InvoiceExtraction, SupportedMediaType } from "../domain/invoice.js";

interface ExtractionRow {
  attempt_count: number;
  created_at: Date;
  error_code: string | null;
  error_message: string | null;
  external_id: string | null;
  file_name: string;
  id: string;
  input_tokens: number | null;
  latency_ms: number | null;
  media_type: SupportedMediaType;
  model: string | null;
  output_tokens: number | null;
  result: InvoiceExtraction | null;
  sha256: string;
  status: ExtractionRecord["status"];
  updated_at: Date;
}

interface EvaluationRow {
  completed_at: Date | null;
  dataset_size: number;
  document_exact_match: number | null;
  field_accuracy: number | null;
  id: string;
  model: string;
  name: string;
  provider: string;
  started_at: Date;
  status: EvaluationSummary["status"];
}

function mapExtraction(row: ExtractionRow): ExtractionRecord {
  const usage: ModelUsage | null =
    row.input_tokens === null || row.output_tokens === null
      ? null
      : { inputTokens: row.input_tokens, outputTokens: row.output_tokens };
  return {
    id: row.id,
    externalId: row.external_id,
    fileName: row.file_name,
    mediaType: row.media_type,
    sha256: row.sha256,
    status: row.status,
    attemptCount: row.attempt_count,
    model: row.model,
    result: row.result,
    error:
      row.error_code && row.error_message
        ? { code: row.error_code, message: row.error_message }
        : null,
    usage,
    latencyMs: row.latency_ms,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function loadFields(client: Pool | PoolClient, runId: string): Promise<FieldMetric[]> {
  const result = await client.query<{
    accuracy: number;
    correct_count: number;
    field_path: string;
    total_count: number;
  }>(
    `SELECT field_path, correct_count, total_count, accuracy
     FROM evaluation_field_metrics WHERE run_id = $1 ORDER BY field_path`,
    [runId]
  );
  return result.rows.map((row) => ({
    field: row.field_path,
    correct: row.correct_count,
    total: row.total_count,
    accuracy: row.accuracy
  }));
}

async function mapEvaluation(
  client: Pool | PoolClient,
  row: EvaluationRow
): Promise<EvaluationSummary> {
  return {
    id: row.id,
    name: row.name,
    provider: row.provider,
    model: row.model,
    datasetSize: row.dataset_size,
    status: row.status,
    fieldAccuracy: row.field_accuracy,
    documentExactMatch: row.document_exact_match,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    fields: await loadFields(client, row.id)
  };
}

export class PostgresRepository implements ExtractionRepository, EvaluationRepository {
  constructor(private readonly pool: Pool) {}

  async ping(): Promise<void> {
    await this.pool.query("SELECT 1");
  }

  async createPending(
    input: DocumentInput,
    sha256: string
  ): Promise<{ created: boolean; record: ExtractionRecord }> {
    const id = randomUUID();
    const inserted = await this.pool.query<ExtractionRow>(
      `INSERT INTO extractions (id, external_id, file_name, media_type, sha256, status)
       VALUES ($1, $2, $3, $4, $5, 'pending')
       ON CONFLICT (external_id) DO NOTHING
       RETURNING *`,
      [id, input.externalId ?? null, input.fileName, input.mediaType, sha256]
    );
    if (inserted.rows[0]) return { created: true, record: mapExtraction(inserted.rows[0]) };

    const existing = await this.pool.query<ExtractionRow>(
      "SELECT * FROM extractions WHERE external_id = $1",
      [input.externalId]
    );
    if (!existing.rows[0]) throw new Error("Idempotent extraction record was not found");
    return { created: false, record: mapExtraction(existing.rows[0]) };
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
    const result = await this.pool.query<ExtractionRow>(
      `UPDATE extractions SET status = 'completed', attempt_count = $2, model = $3,
         result = $4, input_tokens = $5, output_tokens = $6, latency_ms = $7, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [
        id,
        update.attemptCount,
        update.model,
        update.result,
        update.usage.inputTokens,
        update.usage.outputTokens,
        update.latencyMs
      ]
    );
    if (!result.rows[0]) throw new Error(`Extraction ${id} was not found`);
    return mapExtraction(result.rows[0]);
  }

  async fail(
    id: string,
    update: { attemptCount: number; code: string; latencyMs: number; message: string }
  ): Promise<ExtractionRecord> {
    const result = await this.pool.query<ExtractionRow>(
      `UPDATE extractions SET status = 'failed', attempt_count = $2, error_code = $3,
         error_message = $4, latency_ms = $5, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [id, update.attemptCount, update.code, update.message, update.latencyMs]
    );
    if (!result.rows[0]) throw new Error(`Extraction ${id} was not found`);
    return mapExtraction(result.rows[0]);
  }

  async findById(id: string): Promise<ExtractionRecord | null> {
    const result = await this.pool.query<ExtractionRow>("SELECT * FROM extractions WHERE id = $1", [
      id
    ]);
    return result.rows[0] ? mapExtraction(result.rows[0]) : null;
  }

  async createEvaluation(input: {
    datasetSize: number;
    model: string;
    name: string;
    provider: string;
  }): Promise<EvaluationSummary> {
    const result = await this.pool.query<EvaluationRow>(
      `INSERT INTO evaluation_runs (id, name, provider, model, dataset_size, status)
       VALUES ($1, $2, $3, $4, $5, 'running') RETURNING *`,
      [randomUUID(), input.name, input.provider, input.model, input.datasetSize]
    );
    if (!result.rows[0]) throw new Error("Evaluation run could not be created");
    return mapEvaluation(this.pool, result.rows[0]);
  }

  async completeEvaluation(id: string, result: CompletedEvaluation): Promise<EvaluationSummary> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      for (const field of result.fields) {
        await client.query(
          `INSERT INTO evaluation_field_metrics
             (run_id, field_path, correct_count, total_count, accuracy)
           VALUES ($1, $2, $3, $4, $5)`,
          [id, field.field, field.correct, field.total, field.accuracy]
        );
      }
      for (const document of result.documents) {
        await client.query(
          `INSERT INTO evaluation_documents
             (run_id, document_id, correct_fields, total_fields, exact_match, expected, prediction, error_message)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            id,
            document.documentId,
            document.correctFields,
            document.totalFields,
            document.exactMatch,
            document.expected,
            document.prediction,
            document.error
          ]
        );
      }
      const updated = await client.query<EvaluationRow>(
        `UPDATE evaluation_runs SET status = 'completed', field_accuracy = $2,
           document_exact_match = $3, completed_at = NOW() WHERE id = $1 RETURNING *`,
        [id, result.fieldAccuracy, result.documentExactMatch]
      );
      await client.query("COMMIT");
      if (!updated.rows[0]) throw new Error(`Evaluation ${id} was not found`);
      return mapEvaluation(this.pool, updated.rows[0]);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async findEvaluationById(id: string): Promise<EvaluationSummary | null> {
    const result = await this.pool.query<EvaluationRow>(
      "SELECT * FROM evaluation_runs WHERE id = $1",
      [id]
    );
    return result.rows[0] ? mapEvaluation(this.pool, result.rows[0]) : null;
  }

  async findLatestEvaluation(): Promise<EvaluationSummary | null> {
    const result = await this.pool.query<EvaluationRow>(
      "SELECT * FROM evaluation_runs WHERE status = 'completed' ORDER BY completed_at DESC LIMIT 1"
    );
    return result.rows[0] ? mapEvaluation(this.pool, result.rows[0]) : null;
  }
}
