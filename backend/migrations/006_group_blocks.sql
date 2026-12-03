-- Nhóm mà một nick Facebook không đăng được (bị chặn mua/bán). Không theo ngày, không theo bài.

CREATE TABLE IF NOT EXISTS group_blocks (
  id SERIAL PRIMARY KEY,
  fb_user_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  group_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT group_blocks_unique UNIQUE (fb_user_id, group_id)
);

CREATE INDEX IF NOT EXISTS group_blocks_fb_user_idx
  ON group_blocks (fb_user_id);
