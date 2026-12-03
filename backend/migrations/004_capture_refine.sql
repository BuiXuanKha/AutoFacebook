ALTER TABLE captures
  ADD COLUMN IF NOT EXISTS post_text_refined TEXT,
  ADD COLUMN IF NOT EXISTS post_text_refined_at TIMESTAMPTZ;