DROP INDEX IF EXISTS ix_phrase_progress_due;
ALTER TABLE phrase_progress
  DROP COLUMN IF EXISTS stage,
  DROP COLUMN IF EXISTS r1_ok,
  DROP COLUMN IF EXISTS r2_ok,
  DROP COLUMN IF EXISTS interval_days,
  DROP COLUMN IF EXISTS due_at,
  DROP COLUMN IF EXISTS correct_count,
  DROP COLUMN IF EXISTS wrong_count,
  DROP COLUMN IF EXISTS last_review_at;
