-- 背词组：百词斩式逐卡记忆（看词选义 → 看义选词 → 两轮过标记一周后复习）
-- 复用 phrase_progress 表，按账号隔离；status 与 stage 联动：
--   new=gray / learning(仅一轮过)=yellow / learning(答错)=red / mastered=green
ALTER TABLE phrase_progress
  ADD COLUMN IF NOT EXISTS stage text NOT NULL DEFAULT 'new'
    CHECK (stage IN ('new', 'learning', 'mastered')),
  ADD COLUMN IF NOT EXISTS r1_ok boolean NOT NULL DEFAULT false,   -- 第一轮：看词选义已过
  ADD COLUMN IF NOT EXISTS r2_ok boolean NOT NULL DEFAULT false,   -- 第二轮：看义选词已过
  ADD COLUMN IF NOT EXISTS interval_days integer NOT NULL DEFAULT 0, -- 复习间隔：7 / 15 / 30
  ADD COLUMN IF NOT EXISTS due_at timestamptz,                      -- 下次复习时间（mastered 且有值）
  ADD COLUMN IF NOT EXISTS correct_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS wrong_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_review_at timestamptz;

CREATE INDEX IF NOT EXISTS ix_phrase_progress_due
  ON phrase_progress (username, due_at)
  WHERE stage = 'mastered';
