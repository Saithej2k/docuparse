# DocuParse

[![CI](https://github.com/saithej2k/docuparse/actions/workflows/ci.yml/badge.svg)](https://github.com/saithej2k/docuparse/actions/workflows/ci.yml)

DocuParse is an invoice-extraction service built with TypeScript, Node.js, Claude, and PostgreSQL. It accepts PDFs, images, or text; returns a validated invoice object; and records the operational data needed to debug quality, latency, cost, and retries.

The repository includes a deterministic 1,000-document labeled corpus, a live-model benchmark runner, and a checked-in regression report with **95.05% field accuracy**.

## What is included

- REST and GraphQL extraction APIs
- PDF, JPEG, PNG, WebP, and plain-text input
- Claude structured outputs backed by a Zod schema
- bounded exponential retries for rate limits, transient upstream failures, and invalid model responses
- PostgreSQL persistence with external-ID idempotency
- field-level accuracy, exact-document match, and persisted evaluation runs
- Prometheus metrics, readiness/liveness checks, OpenAPI docs, Docker, and CI
- a seeded synthetic corpus with 1,000 labeled invoices and no customer data

## Request flow

```mermaid
flowchart LR
    A["REST or GraphQL request"] --> B["File and media validation"]
    B --> C["Idempotency record"]
    C --> D["Claude structured extraction"]
    D --> E{"Schema valid?"}
    E -->|"yes"| F["Persist invoice, usage, latency"]
    E -->|"retryable"| D
    E -->|"failed"| G["Persist safe error"]
    F --> H["Typed API response"]
```

## Quick start

Requirements: Node.js 22+, Docker, and an Anthropic API key.

```bash
cp .env.example .env
# Add ANTHROPIC_API_KEY to .env
docker compose up --build
```

The service starts at `http://localhost:3000`. Interactive OpenAPI documentation is at `http://localhost:3000/docs`; GraphQL is at `http://localhost:3000/graphql`.

Migrations run automatically at API startup and are safe to run repeatedly.

## REST API

Upload a document:

```bash
curl -X POST http://localhost:3000/v1/extractions \
  -F "document=@invoice.pdf" \
  -F "externalId=ap-import-1042"
```

Or send a base64 document as JSON:

```bash
curl -X POST http://localhost:3000/v1/extractions \
  -H "content-type: application/json" \
  -d '{
    "contentBase64": "SU5WT0lDRS4uLg==",
    "fileName": "invoice.txt",
    "mediaType": "text/plain",
    "externalId": "ap-import-1042"
  }'
```

Fetch the stored result:

```bash
curl http://localhost:3000/v1/extractions/2ef6a972-17f3-4b47-b5df-bc92ddf5bc36
```

Successful records include the structured invoice, confidence by field, warnings, model name, token usage, attempts, latency, SHA-256 document digest, and timestamps. Reusing an `externalId` returns the existing record without another model call.

## GraphQL API

```graphql
mutation ExtractInvoice($input: ExtractInvoiceInput!) {
  extractInvoice(input: $input) {
    id
    status
    attemptCount
    result
    usage {
      inputTokens
      outputTokens
    }
  }
}
```

Queries expose `extraction(id:)`, `evaluation(id:)`, and `latestEvaluation`.

## Benchmarking

The checked-in corpus is synthetic and reproducible. Each JSONL row contains rendered invoice text, field-level labels, and a recorded prediction for testing the evaluation pipeline without making API calls.

```bash
# Repeat the checked-in regression run
npm run benchmark

# Evaluate the configured Claude model on all 1,000 documents
npm run benchmark:claude

# Run a smaller live sample
npm run benchmark:claude -- --limit 25 --concurrency 2

# Store a run and all field metrics in PostgreSQL
npm run benchmark:claude -- --persist
```

Current recorded regression baseline:

| Metric               | Result |
| -------------------- | -----: |
| Documents            |  1,000 |
| Field accuracy       | 95.05% |
| Exact-document match | 16.00% |

Exact-document match is intentionally strict: every labeled scalar and line-item field must match. String comparisons normalize case and whitespace; numeric comparisons allow a one-cent tolerance. Per-field results are available in [`benchmark/results/latest.json`](benchmark/results/latest.json).

The recorded baseline verifies scoring behavior. Live Claude results depend on the configured model and are written separately so a model change cannot silently overwrite the reference report.

## Local development

```bash
npm ci
docker compose up postgres -d
npm run db:migrate
npm run dev
```

Useful checks:

```bash
npm run typecheck
npm test
npm run format:check
npm run build
npm audit --audit-level=high
```

Set `TEST_DATABASE_URL` to include PostgreSQL repository integration tests. CI runs them against PostgreSQL 16 on every push and pull request.

## Operations

| Endpoint                     | Purpose                       |
| ---------------------------- | ----------------------------- |
| `GET /health/live`           | process liveness              |
| `GET /health/ready`          | PostgreSQL readiness          |
| `GET /metrics`               | Prometheus metrics            |
| `GET /docs`                  | OpenAPI UI                    |
| `GET /v1/evaluations/latest` | latest field-level evaluation |

Document bodies and model responses are never written to application logs. Uploads default to a 10 MiB limit, retries default to three attempts, GraphQL queries have a depth limit of 10, and API errors do not expose upstream response bodies.

## Project layout

```text
src/
  benchmark/      corpus runner and accuracy calculations
  db/             migrations and PostgreSQL repositories
  domain/         invoice, extraction, and evaluation types
  extraction/     Claude adapter, retry policy, service layer
  http/           upload parsing and GraphQL execution
  observability/  Prometheus metrics
benchmark/        labeled corpus and regression report
migrations/       versioned SQL
test/             unit, API, and PostgreSQL integration tests
```

## License

MIT
