CREATE TABLE IF NOT EXISTS active_posting_session (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  capture_id INTEGER REFERENCES captures(id) ON DELETE SET NULL,
  session_date DATE NOT NULL DEFAULT CURRENT_DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO active_posting_session (id, capture_id, session_date)
VALUES (1, NULL, CURRENT_DATE)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS group_post_marks (
  id SERIAL PRIMARY KEY,
  capture_id INTEGER NOT NULL REFERENCES captures(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL,
  group_name TEXT,
  posted_date DATE NOT NULL DEFAULT CURRENT_DATE,
  posted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT group_post_marks_unique UNIQUE (capture_id, group_id, posted_date)
);

CREATE INDEX IF NOT EXISTS group_post_marks_date_idx ON group_post_marks(posted_date);