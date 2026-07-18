import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db/client.js";
import { migrate } from "./db/migrate.js";
import { PostgresRepository } from "./db/postgres-repository.js";
import { ClaudeInvoiceExtractor } from "./extraction/claude-extractor.js";
import { ExtractionService } from "./extraction/extraction-service.js";
import { ServiceMetrics } from "./observability/metrics.js";

export async function startServer() {
  const config = loadConfig();
  if (!config.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is required to start the API");

  await migrate(config.DATABASE_URL);
  const pool = createPool(config.DATABASE_URL);
  const repository = new PostgresRepository(pool);
  const metrics = new ServiceMetrics();
  const extractor = new ClaudeInvoiceExtractor(config.ANTHROPIC_API_KEY, config.ANTHROPIC_MODEL);
  const extractionService = new ExtractionService(repository, extractor, {
    baseDelayMs: config.EXTRACTION_RETRY_BASE_MS,
    maxAttempts: config.EXTRACTION_MAX_ATTEMPTS,
    metrics
  });
  const app = await createApp({
    evaluations: repository,
    extractionService,
    logger: { level: config.LOG_LEVEL },
    maxFileBytes: config.MAX_FILE_BYTES,
    metrics,
    repository
  });
  app.addHook("onClose", async () => pool.end());
  await app.listen({ host: config.HOST, port: config.PORT });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "shutting down");
    await app.close();
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  return app;
}

const isEntrypoint = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isEntrypoint) await startServer();
