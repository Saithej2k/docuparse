import { buildSchema, graphql, parse, type DocumentNode, type SelectionSetNode } from "graphql";
import { z } from "zod";
import type { EvaluationRepository } from "../domain/evaluation.js";
import type { ExtractionService } from "../extraction/extraction-service.js";

const schema = buildSchema(`
  scalar JSON

  type ModelUsage { inputTokens: Int!, outputTokens: Int! }
  type ExtractionError { code: String!, message: String! }
  type Extraction {
    id: ID!
    externalId: String
    fileName: String!
    mediaType: String!
    sha256: String!
    status: String!
    attemptCount: Int!
    model: String
    result: JSON
    error: ExtractionError
    usage: ModelUsage
    latencyMs: Int
    createdAt: String!
    updatedAt: String!
  }
  type FieldMetric { field: String!, correct: Int!, total: Int!, accuracy: Float! }
  type Evaluation {
    id: ID!
    name: String!
    provider: String!
    model: String!
    datasetSize: Int!
    status: String!
    fieldAccuracy: Float
    documentExactMatch: Float
    fields: [FieldMetric!]!
    startedAt: String!
    completedAt: String
  }
  input ExtractInvoiceInput {
    contentBase64: String!
    fileName: String!
    mediaType: String!
    externalId: String
  }
  type Query {
    extraction(id: ID!): Extraction
    evaluation(id: ID!): Evaluation
    latestEvaluation: Evaluation
  }
  type Mutation { extractInvoice(input: ExtractInvoiceInput!): Extraction! }
`);

const requestSchema = z.object({
  operationName: z.string().optional(),
  query: z.string().min(1).max(50_000),
  variables: z.record(z.string(), z.unknown()).optional()
});

const mutationInputSchema = z.object({
  contentBase64: z.string().min(1),
  externalId: z.string().min(1).max(200).nullish(),
  fileName: z.string().min(1).max(255),
  mediaType: z.enum(["application/pdf", "image/jpeg", "image/png", "image/webp", "text/plain"])
});

function selectionDepth(selection: SelectionSetNode | undefined, depth = 0): number {
  if (!selection) return depth;
  return Math.max(
    depth,
    ...selection.selections.map((node) =>
      "selectionSet" in node ? selectionDepth(node.selectionSet, depth + 1) : depth + 1
    )
  );
}

function queryDepth(document: DocumentNode): number {
  return Math.max(
    0,
    ...document.definitions.map((definition) =>
      "selectionSet" in definition ? selectionDepth(definition.selectionSet) : 0
    )
  );
}

function isoDates<
  T extends { completedAt?: Date | null; createdAt?: Date; startedAt?: Date; updatedAt?: Date }
>(value: T | null) {
  if (!value) return null;
  return {
    ...value,
    ...(value.createdAt ? { createdAt: value.createdAt.toISOString() } : {}),
    ...(value.updatedAt ? { updatedAt: value.updatedAt.toISOString() } : {}),
    ...(value.startedAt ? { startedAt: value.startedAt.toISOString() } : {}),
    ...(value.completedAt ? { completedAt: value.completedAt.toISOString() } : {})
  };
}

export function createGraphQLExecutor(
  extractionService: ExtractionService,
  evaluations: EvaluationRepository,
  maxFileBytes: number
) {
  const rootValue = {
    extraction: async ({ id }: { id: string }) => isoDates(await extractionService.getById(id)),
    evaluation: async ({ id }: { id: string }) =>
      isoDates(await evaluations.findEvaluationById(id)),
    latestEvaluation: async () => isoDates(await evaluations.findLatestEvaluation()),
    extractInvoice: async ({ input }: { input: unknown }) => {
      const parsed = mutationInputSchema.parse(input);
      const data = Buffer.from(parsed.contentBase64, "base64");
      if (data.length === 0 || data.length > maxFileBytes) throw new Error("Invalid document size");
      return isoDates(
        await extractionService.extract({
          data,
          fileName: parsed.fileName,
          mediaType: parsed.mediaType,
          ...(parsed.externalId ? { externalId: parsed.externalId } : {})
        })
      );
    }
  };

  return async (body: unknown) => {
    const request = requestSchema.parse(body);
    const document = parse(request.query);
    if (queryDepth(document) > 10) throw new Error("GraphQL query exceeds the maximum depth of 10");
    return graphql({
      schema,
      source: request.query,
      rootValue,
      variableValues: request.variables,
      operationName: request.operationName
    });
  };
}
