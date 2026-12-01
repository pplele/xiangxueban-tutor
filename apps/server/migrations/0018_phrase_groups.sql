-- 背词组：真题核心词组 765 条，按核心动词/介词/语义场景分 40 组
-- username='*' 为公共内置词组（PDF 导入），其它为个人添加；掌握状态按账号隔离。
CREATE TABLE IF NOT EXISTS phrase_words (
  id          bigserial   PRIMARY KEY,
  username    text        NOT NULL,
  group_key   text        NOT NULL,
  term        text        NOT NULL,
  meaning     text        NOT NULL DEFAULT '',
  kind        text        NOT NULL DEFAULT 'phrase',   -- phr. / phrv. / idm. 统一按 phrase 展示
  tag         text        NOT NULL DEFAULT 'phr.',     -- 原始词性标签
  sort_no     integer     NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_phrase_words
  ON phrase_words (username, group_key, lower(term));
CREATE INDEX IF NOT EXISTS ix_phrase_words_group
  ON phrase_words (username, group_key, sort_no, id);

CREATE TABLE IF NOT EXISTS phrase_progress (
  username    text        NOT NULL,
  word_id     bigint      NOT NULL REFERENCES phrase_words(id) ON DELETE CASCADE,
  status      text        NOT NULL DEFAULT 'gray'
              CHECK (status IN ('gray', 'green', 'yellow', 'red')),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (username, word_id)
);
