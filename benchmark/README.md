# Benchmark corpus

`data/invoices.jsonl` contains 1,000 deterministic, synthetic invoice documents with field-level labels. No customer or production data is included.

Each row has:

- the rendered source document;
- the expected structured invoice;
- a recorded prediction used to regression-test the scoring pipeline without API calls.

Run `npm run benchmark` for the repeatable offline evaluation. Run `npm run benchmark:claude` with `ANTHROPIC_API_KEY` set to evaluate the current configured model against all 1,000 documents. Add `-- --limit 25` for a smaller live smoke test, or `-- --persist` with `DATABASE_URL` set to store the run and its per-field metrics in PostgreSQL.

The corpus can be regenerated with `npm run benchmark:generate`; generation is seeded, so labels and recorded results remain stable.
