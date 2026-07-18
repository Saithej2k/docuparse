import "dotenv/config";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";
import { createPool } from "../db/client.js";
import { migrate } from "../db/migrate.js";
import { PostgresRepository } from "../db/postgres-repository.js";
import { ClaudeInvoiceExtractor } from "../extraction/claude-extractor.js";
import { invoiceSchema } from "../domain/invoice.js";
import { runBenchmark, type PredictionFunction } from "./runner.js";
import type { BenchmarkCase, BenchmarkReport } from "./types.js";

interface Arguments {
  concurrency: number;
  dataset: string;
  limit?: number;
  output: string;
  persist: boolean;
  provider: "claude" | "recorded";
}

function parseArguments(values: string[]): Arguments {
  const read = (name: string) => {
    const index = values.indexOf(name);
    return index >= 0 ? values[index + 1] : undefined;
  };
  const provider = read("--provider") ?? "recorded";
  if (provider !== "recorded" && provider !== "claude")
    throw new Error("Unknown benchmark provider");
  const limitValue = read("--limit");
  return {
    provider,
    dataset: resolve(read("--dataset") ?? "benchmark/data/invoices.jsonl"),
    output: resolve(read("--output") ?? "benchmark/results/latest.json"),
    concurrency: Number(read("--concurrency") ?? (provider === "claude" ? 2 : 16)),
    persist: values.includes("--persist"),
    ...(limitValue ? { limit: Number(limitValue) } : {})
  };
}

async function loadDataset(path: string): Promise<BenchmarkCase[]> {
  const lines = (await readFile(path, "utf8")).trim().split("\n");
  return lines.map((line, index) => {
    const row = JSON.parse(line) as BenchmarkCase;
    return {
      ...row,
      expected: invoiceSchema.parse(row.expected),
      recordedPrediction: invoiceSchema.parse(row.recordedPrediction),
      id: row.id || `invoice-${String(index + 1).padStart(4, "0")}`
    };
  });
}

async function main() {
  const args = parseArguments(process.argv.slice(2));
  const allRows = await loadDataset(args.dataset);
  const rows = args.limit ? allRows.slice(0, args.limit) : allRows;
  const model = process.env.ANTHROPIC_MODEL ?? "claude-haiku-4-5-20251001";
  let predict: PredictionFunction;

  if (args.provider === "recorded") {
    predict = async (row) => row.recordedPrediction;
  } else {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY is required for a live Claude benchmark");
    const extractor = new ClaudeInvoiceExtractor(apiKey, model);
    predict = async (row) =>
      (
        await extractor.extract({
          data: Buffer.from(row.documentText),
          fileName: row.fileName,
          mediaType: "text/plain",
          externalId: row.id
        })
      ).invoice;
  }

  const result = await runBenchmark(rows, predict, args.concurrency);
  let evaluationId: string | undefined;
  if (args.persist) {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) throw new Error("DATABASE_URL is required with --persist");
    await migrate(databaseUrl);
    const pool = createPool(databaseUrl);
    try {
      const repository = new PostgresRepository(pool);
      const evaluation = await repository.createEvaluation({
        name: `invoice-regression-${new Date().toISOString().slice(0, 10)}`,
        provider: args.provider,
        model: args.provider === "recorded" ? "recorded-reference" : model,
        datasetSize: rows.length
      });
      await repository.completeEvaluation(evaluation.id, result);
      evaluationId = evaluation.id;
    } finally {
      await pool.end();
    }
  }

  const report: BenchmarkReport & { evaluationId?: string } = {
    dataset: relative(process.cwd(), args.dataset),
    datasetSize: rows.length,
    provider: args.provider,
    model: args.provider === "recorded" ? "recorded-reference" : model,
    generatedAt: new Date().toISOString(),
    fieldAccuracy: result.fieldAccuracy,
    documentExactMatch: result.documentExactMatch,
    fields: result.fields,
    documents: result.documents.map(
      ({ expected: _expected, prediction: _prediction, ...document }) => document
    ),
    ...(evaluationId ? { evaluationId } : {})
  };
  await mkdir(dirname(args.output), { recursive: true });
  await writeFile(args.output, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(
    `Scored ${rows.length} invoices: ${(result.fieldAccuracy * 100).toFixed(2)}% field accuracy, ` +
      `${(result.documentExactMatch * 100).toFixed(2)}% exact-document match.\n`
  );
}

await main();
