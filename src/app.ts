import multipart from "@fastify/multipart";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import Fastify, { type FastifyBaseLogger } from "fastify";
import { z } from "zod";
import type { EvaluationRepository } from "./domain/evaluation.js";
import { AppError, ExtractionFailedError } from "./domain/errors.js";
import type { ExtractionRepository } from "./domain/extraction.js";
import type { ExtractionService } from "./extraction/extraction-service.js";
import { createGraphQLExecutor } from "./http/graphql.js";
import { parseDocumentInput } from "./http/input.js";
import type { ServiceMetrics } from "./observability/metrics.js";

export interface AppDependencies {
  evaluations: EvaluationRepository;
  extractionService: ExtractionService;
  logger?: boolean | { level: string } | FastifyBaseLogger;
  maxFileBytes: number;
  metrics: ServiceMetrics;
  repository: ExtractionRepository;
}

const idParamsSchema = z.object({ id: z.uuid() });

function problem(code: string, message: string, requestId: string, extractionId?: string) {
  return {
    error: {
      code,
      message,
      ...(extractionId ? { extractionId } : {})
    },
    requestId
  };
}

export async function createApp(dependencies: AppDependencies) {
  const app = Fastify({
    logger: dependencies.logger ?? false,
    bodyLimit: dependencies.maxFileBytes * 2,
    requestIdHeader: "x-request-id"
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: "DocuParse API",
        description: "Schema-validated invoice extraction and field-level evaluation metrics.",
        version: "1.0.0"
      },
      tags: [
        { name: "extractions", description: "Invoice extraction" },
        { name: "evaluations", description: "Benchmark results" },
        { name: "operations", description: "Service operations" }
      ]
    }
  });
  await app.register(swaggerUi, { routePrefix: "/docs" });
  await app.register(multipart, {
    limits: { fileSize: dependencies.maxFileBytes, files: 1, fields: 4 }
  });

  const executeGraphQL = createGraphQLExecutor(
    dependencies.extractionService,
    dependencies.evaluations,
    dependencies.maxFileBytes
  );

  app.get(
    "/health/live",
    {
      schema: {
        tags: ["operations"],
        response: { 200: { type: "object", properties: { status: { type: "string" } } } }
      }
    },
    async () => ({ status: "ok" })
  );

  app.get(
    "/health/ready",
    {
      schema: {
        tags: ["operations"],
        response: {
          200: {
            type: "object",
            properties: { database: { type: "string" }, status: { type: "string" } }
          },
          503: {
            type: "object",
            properties: { database: { type: "string" }, status: { type: "string" } }
          }
        }
      }
    },
    async (_request, reply) => {
      try {
        await dependencies.repository.ping();
        return { status: "ok", database: "ok" };
      } catch {
        return reply.status(503).send({ status: "unavailable", database: "unavailable" });
      }
    }
  );

  app.get("/metrics", { schema: { hide: true } }, async (_request, reply) => {
    return reply
      .header("content-type", dependencies.metrics.registry.contentType)
      .send(await dependencies.metrics.registry.metrics());
  });

  app.post(
    "/v1/extractions",
    {
      schema: {
        tags: ["extractions"],
        summary: "Extract a structured invoice",
        description:
          "Accepts multipart form-data with a document file, or JSON with contentBase64, fileName, mediaType, and optional externalId."
      }
    },
    async (request, reply) => {
      const document = await parseDocumentInput(request, dependencies.maxFileBytes);
      const record = await dependencies.extractionService.extract(document);
      return reply.status(201).send(record);
    }
  );

  app.get(
    "/v1/extractions/:id",
    {
      schema: {
        tags: ["extractions"],
        summary: "Get an extraction by ID",
        params: {
          type: "object",
          required: ["id"],
          properties: { id: { type: "string", format: "uuid" } }
        }
      }
    },
    async (request, reply) => {
      const { id } = idParamsSchema.parse(request.params);
      const record = await dependencies.extractionService.getById(id);
      if (!record)
        return reply.status(404).send(problem("NOT_FOUND", "Extraction not found", request.id));
      return record;
    }
  );

  app.get(
    "/v1/evaluations/latest",
    { schema: { tags: ["evaluations"], summary: "Get the latest completed evaluation" } },
    async (request, reply) => {
      const evaluation = await dependencies.evaluations.findLatestEvaluation();
      if (!evaluation)
        return reply.status(404).send(problem("NOT_FOUND", "Evaluation not found", request.id));
      return evaluation;
    }
  );

  app.get(
    "/v1/evaluations/:id",
    {
      schema: {
        tags: ["evaluations"],
        summary: "Get an evaluation and its per-field metrics",
        params: {
          type: "object",
          required: ["id"],
          properties: { id: { type: "string", format: "uuid" } }
        }
      }
    },
    async (request, reply) => {
      const { id } = idParamsSchema.parse(request.params);
      const evaluation = await dependencies.evaluations.findEvaluationById(id);
      if (!evaluation)
        return reply.status(404).send(problem("NOT_FOUND", "Evaluation not found", request.id));
      return evaluation;
    }
  );

  app.post(
    "/graphql",
    {
      schema: {
        tags: ["extractions", "evaluations"],
        summary: "GraphQL endpoint",
        body: {
          type: "object",
          required: ["query"],
          properties: {
            query: { type: "string" },
            variables: { type: "object", additionalProperties: true },
            operationName: { type: "string" }
          }
        }
      }
    },
    async (request) => executeGraphQL(request.body)
  );

  app.setErrorHandler((error, request, reply) => {
    request.log.error({ err: error }, "request failed");
    if (error instanceof AppError) {
      const extractionId = error instanceof ExtractionFailedError ? error.extractionId : undefined;
      return reply
        .status(error.statusCode)
        .send(problem(error.code, error.message, request.id, extractionId));
    }
    if (error instanceof z.ZodError) {
      return reply
        .status(400)
        .send(problem("INVALID_REQUEST", "The request is invalid", request.id));
    }
    if (
      error instanceof Error &&
      "statusCode" in error &&
      typeof error.statusCode === "number" &&
      error.statusCode < 500
    ) {
      return reply
        .status(error.statusCode)
        .send(problem("INVALID_REQUEST", error.message, request.id));
    }
    return reply
      .status(500)
      .send(problem("INTERNAL_ERROR", "An unexpected error occurred", request.id));
  });

  return app;
}
