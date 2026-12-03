-- Đánh dấu đăng nhóm theo từng nick Facebook (c_user), bài capture vẫn dùng chung

ALTER TABLE group_post_marks
  ADD COLUMN IF NOT EXISTS fb_user_id TEXT NOT NULL DEFAULT '__legacy__';

ALTER TABLE group_post_marks
  DROP CONSTRAINT IF EXISTS group_post_marks_unique;

ALTER TABLE group_post_marks
  ADD CONSTRAINT group_post_marks_unique
  UNIQUE (capture_id, group_id, posted_date, fb_user_id);

CREATE INDEX IF NOT EXISTS group_post_marks_fb_user_idx
  ON group_post_marks (fb_user_id, capture_id, posted_date);