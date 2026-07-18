CREATE TABLE IF NOT EXISTS extractions (
  id UUID PRIMARY KEY,
  external_id TEXT UNIQUE,
  file_name TEXT NOT NULL,
  media_type TEXT NOT NULL CHECK (media_type IN (
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/plain'
  )),
  sha256 CHAR(64) NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  model TEXT,
  result JSONB,
  error_code TEXT,
  error_message TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  latency_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT completed_result CHECK (status <> 'completed' OR result IS NOT NULL),
  CONSTRAINT failed_error CHECK (status <> 'failed' OR error_code IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS extractions_status_created_idx ON extractions (status, created_at DESC);
CREATE INDEX IF NOT EXISTS extractions_sha256_idx ON extractions (sha256);

CREATE TABLE IF NOT EXISTS evaluation_runs (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  dataset_size INTEGER NOT NULL CHECK (dataset_size > 0),
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
  field_accuracy DOUBLE PRECISION,
  document_exact_match DOUBLE PRECISION,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS evaluation_field_metrics (
  run_id UUID NOT NULL REFERENCES evaluation_runs(id) ON DELETE CASCADE,
  field_path TEXT NOT NULL,
  correct_count INTEGER NOT NULL CHECK (correct_count >= 0),
  total_count INTEGER NOT NULL CHECK (total_count >= 0),
  accuracy DOUBLE PRECISION NOT NULL CHECK (accuracy >= 0 AND accuracy <= 1),
  PRIMARY KEY (run_id, field_path)
);

CREATE TABLE IF NOT EXISTS evaluation_documents (
  run_id UUID NOT NULL REFERENCES evaluation_runs(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL,
  correct_fields INTEGER NOT NULL CHECK (correct_fields >= 0),
  total_fields INTEGER NOT NULL CHECK (total_fields >= 0),
  exact_match BOOLEAN NOT NULL,
  expected JSONB NOT NULL,
  prediction JSONB,
  error_message TEXT,
  PRIMARY KEY (run_id, document_id)
);

CREATE INDEX IF NOT EXISTS evaluation_runs_completed_idx
  ON evaluation_runs (completed_at DESC)
  WHERE status = 'completed';
