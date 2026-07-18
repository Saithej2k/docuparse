import type { InvoiceExtraction, SupportedMediaType } from "./invoice.js";

export type ExtractionStatus = "pending" | "completed" | "failed";

export interface DocumentInput {
  data: Buffer;
  externalId?: string;
  fileName: string;
  mediaType: SupportedMediaType;
}

export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ExtractorResult extends InvoiceExtraction {
  model: string;
  usage: ModelUsage;
}

export interface ExtractionRecord {
  id: string;
  externalId: string | null;
  fileName: string;
  mediaType: SupportedMediaType;
  sha256: string;
  status: ExtractionStatus;
  attemptCount: number;
  model: string | null;
  result: InvoiceExtraction | null;
  error: { code: string; message: string } | null;
  usage: ModelUsage | null;
  latencyMs: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface InvoiceExtractor {
  extract(document: DocumentInput): Promise<ExtractorResult>;
}

export interface ExtractionRepository {
  complete(
    id: string,
    update: {
      attemptCount: number;
      latencyMs: number;
      model: string;
      result: InvoiceExtraction;
      usage: ModelUsage;
    }
  ): Promise<ExtractionRecord>;
  createPending(
    input: DocumentInput,
    sha256: string
  ): Promise<{ created: boolean; record: ExtractionRecord }>;
  fail(
    id: string,
    update: { attemptCount: number; code: string; latencyMs: number; message: string }
  ): Promise<ExtractionRecord>;
  findById(id: string): Promise<ExtractionRecord | null>;
  ping(): Promise<void>;
}
