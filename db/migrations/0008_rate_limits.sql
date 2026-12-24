CREATE TABLE request_rate_limits (
  bucket_hash text PRIMARY KEY CHECK (length(bucket_hash) = 64),
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX request_rate_limits_expiry_idx ON request_rate_limits(window_started_at);
