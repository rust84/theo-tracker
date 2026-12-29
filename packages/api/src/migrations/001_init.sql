CREATE TABLE IF NOT EXISTS households (
  id text PRIMARY KEY,
  members text[] NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  id uuid PRIMARY KEY,
  household_id text NOT NULL REFERENCES households(id),
  author text NOT NULL,
  type text NOT NULL CHECK (type IN ('feed','toilet','wake')),
  time timestamptz NOT NULL,
  logged_at timestamptz NOT NULL,
  tombstoned boolean NOT NULL DEFAULT false,
  details jsonb,
  seq bigserial UNIQUE NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
