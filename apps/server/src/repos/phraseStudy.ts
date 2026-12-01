/** 背词组·百词斩式逐卡记忆：今日队列 / 选择题生成 / 两轮判分 / 复习到期 */
import { many, one, pool } from '../db/pool';
import { PHRASE_GROUP_KEYS, type PhraseStatus } from '@tutor/shared';
import { isValidGroup } from './phraseWords';

export interface StudyCard {
  id: number;
  term: string;
  meaning: string;
  tag: string;
  groupKey: string;
  stage: 'new' | 'learning' | 'mastered';
  r1Ok: boolean;
  r2Ok: boolean;
  dueAt: string | null;
  correctCount: number;
  wrongCount: number;
}

export interface QuizOption {
  id: number;
  text: string;
}
export interface Quiz {
  wordId: number;
  round: 1 | 2;
  prompt: string;
  /** 题面提示：看词组选中文 / 看中文选词组 */
  hint: string;
  options: QuizOption[];
}

export interface StudyStats {
  total: number;
  newCount: number;
  learningCount: number;
  masteredCount: number;
  dueCount: number;
}

const CARD_SQL = `
  SELECT w.id::int AS id, w.term, w.meaning, w.tag, w.group_key AS "groupKey",
         COALESCE(p.stage,'new') AS stage,
         COALESCE(p.r1_ok,false) AS "r1Ok",
         COALESCE(p.r2_ok,false) AS "r2Ok",
         p.due_at AS "dueAt",
         COALESCE(p.correct_count,0) AS "correctCount",
         COALESCE(p.wrong_count,0) AS "wrongCount"
    FROM phrase_words w
    LEFT JOIN phrase_progress p ON p.word_id=w.id AND p.username=$1
   WHERE w.username IN ('*', $1)`;

function areaOf(groupKey: string): string {
  if (groupKey.startsWith('verb:')) return 'verb';
  if (groupKey.startsWith('prep:')) return 'prep';
  if (groupKey.startsWith('idiom:')) return 'idiom';
  return 'noun';
}

/** 今日队列：到期复习优先 → 学习中 → 新词补足，最多 limit 张 */
export async function studyQueue(username: string, groupKey: string | 'all', limit: number): Promise<StudyCard[]> {
  if (groupKey !== 'all' && !isValidGroup(groupKey)) return [];
  const where = groupKey === 'all' ? '' : ` AND w.group_key='${groupKey.replace(/'/g, "''")}'`;
  const rows = await many<StudyCard>(
    `${CARD_SQL}${where}
     ORDER BY
       CASE WHEN COALESCE(p.stage,'new')='mastered' AND p.due_at <= now() THEN 0
            WHEN COALESCE(p.stage,'new')='learning' THEN 1
            WHEN COALESCE(p.stage,'new')='mastered' AND p.due_at > now() THEN 3
            ELSE 2 END,
       p.due_at NULLS LAST, w.sort_no, w.id`,
    [username],
  );
  // 已掌握且未到期的词不进入今日队列
  const available = rows.filter((c) => !(c.stage === 'mastered' && c.dueAt && new Date(c.dueAt).getTime() > Date.now()));
  return available.slice(0, limit);
}

/** 今日总览统计（可限定分组） */
export async function studyStats(username: string, groupKey: string | 'all'): Promise<StudyStats> {
  if (groupKey !== 'all' && !isValidGroup(groupKey)) {
    return { total: 0, newCount: 0, learningCount: 0, masteredCount: 0, dueCount: 0 };
  }
  const where = groupKey === 'all' ? '' : ` AND w.group_key='${groupKey.replace(/'/g, "''")}'`;
  const rows = await many<{
    stage: string; due_at: string | null;
  }>(
    `SELECT COALESCE(p.stage,'new') AS stage, p.due_at
       FROM phrase_words w
       LEFT JOIN phrase_progress p ON p.word_id=w.id AND p.username=$1
      WHERE w.username IN ('*', $1)${where}`,
    [username],
  );
  let newCount = 0, learningCount = 0, masteredCount = 0, dueCount = 0;
  for (const r of rows) {
    if (r.stage === 'mastered') {
      masteredCount++;
      if (r.due_at && new Date(r.due_at).getTime() <= Date.now()) dueCount++;
    } else if (r.stage === 'learning') learningCount++;
    else newCount++;
  }
  return { total: rows.length, newCount, learningCount, masteredCount, dueCount };
}

/** 取干扰词组：优先同组近似词，不足补同区，再补全局 */
async function distractors(username: string, wordId: number, groupKey: string, need: number): Promise<{ id: number; term: string; meaning: string }[]> {
  const fetch = async (sql: string) =>
    many<{ id: number; term: string; meaning: string }>(
      `SELECT id::int AS id, term, meaning FROM phrase_words
        WHERE username IN ('*', $1) AND id <> $2 AND meaning <> '' ${sql}
        ORDER BY random() LIMIT $3`,
      [username, wordId, need * 3],
    );

  const seen = new Set<string>();
  const picked: { id: number; term: string; meaning: string }[] = [];
  const add = (list: { id: number; term: string; meaning: string }[]) => {
    for (const d of list) {
      const key = d.term.toLowerCase().trim();
      if (seen.has(key) || picked.length >= need) continue;
      seen.add(key);
      picked.push(d);
    }
  };

  add(await fetch(`AND group_key='${groupKey.replace(/'/g, "''")}'`));
  if (picked.length < need) {
    const area = areaOf(groupKey);
    const like = area === 'noun' ? `group_key IN ('phrase:noun','other')` : `group_key LIKE '${area}:%'`;
    add(await fetch(`AND ${like}`));
  }
  if (picked.length < need) add(await fetch(`AND 1=1`));
  return picked.slice(0, need);
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 生成一题：round=1 看英文选中文；round=2 看中文选英文 */
export async function makeQuiz(username: string, wordId: number, round: 1 | 2): Promise<Quiz | null> {
  const target = await one<{ id: number; term: string; meaning: string; group_key: string }>(
    `SELECT id::int AS id, term, meaning, group_key FROM phrase_words
      WHERE id=$2 AND username IN ('*', $1)`,
    [username, wordId],
  );
  if (!target) return null;
  const distract = await distractors(username, wordId, target.group_key, 3);
  const options: QuizOption[] = shuffle([
    { id: target.id, text: round === 1 ? target.meaning : target.term },
    ...distract.map((d) => ({ id: d.id, text: round === 1 ? d.meaning : d.term })),
  ]);
  return {
    wordId,
    round,
    prompt: round === 1 ? target.term : target.meaning,
    hint: round === 1 ? '看词组，选中文意思' : '看中文，选对应的英文词组',
    options,
  };
}

export interface AnswerResult {
  correct: boolean;
  correctId: number;
  correctText: string;
  nextRound: 1 | 2 | 'done';
  status: PhraseStatus;
  stage: 'new' | 'learning' | 'mastered';
  intervalDays: number;
  dueAt: string | null;
}

/** 提交答案：服务端判分（正确项永远是 wordId 本身），更新两轮状态与复习到期 */
export async function submitAnswer(
  username: string,
  wordId: number,
  round: 1 | 2,
  choiceId: number,
): Promise<AnswerResult | null> {
  const target = await one<{ id: number; term: string; meaning: string }>(
    `SELECT id::int AS id, term, meaning FROM phrase_words
      WHERE id=$2 AND username IN ('*', $1)`,
    [username, wordId],
  );
  if (!target) return null;
  const prev = await one<{
    stage: string; r1_ok: boolean; r2_ok: boolean; interval_days: number;
  }>(
    `SELECT COALESCE(stage,'new') AS stage, COALESCE(r1_ok,false) AS r1_ok,
            COALESCE(r2_ok,false) AS r2_ok, COALESCE(interval_days,0) AS interval_days
       FROM phrase_progress WHERE username=$1 AND word_id=$2`,
    [username, wordId],
  );

  const correct = choiceId === wordId;
  let status: PhraseStatus;
  let stage: 'new' | 'learning' | 'mastered';
  let r1Ok = prev?.r1_ok ?? false;
  let r2Ok = prev?.r2_ok ?? false;
  let intervalDays = prev?.interval_days ?? 0;
  let dueAt: string | null = null;

  if (!correct) {
    // 答错：本词打回学习态，当场重来
    status = 'red'; stage = 'learning';
    r1Ok = false; r2Ok = false; intervalDays = 0;
  } else if (round === 1) {
    // 第一轮过：只记 r1，等第二轮
    status = 'yellow'; stage = 'learning';
    r1Ok = true; r2Ok = false;
  } else {
    // 第二轮过：若第一轮也过 → 掌握，7 天后再见（复习通过则间隔递增）
    r2Ok = true;
    const wasMastered = (prev?.stage ?? 'new') === 'mastered';
    if (r1Ok && r2Ok) {
      intervalDays = wasMastered
        ? Math.min(intervalDays >= 15 ? 30 : intervalDays >= 7 ? 15 : 15, 30)
        : 7;
      status = 'green'; stage = 'mastered';
      dueAt = new Date(Date.now() + intervalDays * 86400_000).toISOString();
    } else {
      status = 'yellow'; stage = 'learning';
    }
  }

  await pool.query(
    `INSERT INTO phrase_progress
       (username, word_id, status, stage, r1_ok, r2_ok, interval_days, due_at,
        correct_count, wrong_count, last_review_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8, CASE WHEN $9 THEN 1 ELSE 0 END,
             CASE WHEN $9 THEN 0 ELSE 1 END, now(), now())
     ON CONFLICT (username, word_id) DO UPDATE SET
       status=EXCLUDED.status, stage=EXCLUDED.stage,
       r1_ok=EXCLUDED.r1_ok, r2_ok=EXCLUDED.r2_ok,
       interval_days=EXCLUDED.interval_days, due_at=EXCLUDED.due_at,
       correct_count=phrase_progress.correct_count+EXCLUDED.correct_count,
       wrong_count=phrase_progress.wrong_count+EXCLUDED.wrong_count,
       last_review_at=now(), updated_at=now()`,
    [username, wordId, status, stage, r1Ok, r2Ok, intervalDays, dueAt, correct],
  );

  return {
    correct,
    correctId: wordId,
    correctText: round === 1 ? target.meaning : target.term,
    nextRound: !correct ? 1 : round === 1 ? 2 : stage === 'mastered' ? 'done' : 1,
    status, stage, intervalDays, dueAt,
  };
}

/** 重置某分组的逐卡学习进度（词组本身不动） */
export async function resetStudy(username: string, groupKey: string): Promise<number> {
  if (!isValidGroup(groupKey)) return 0;
  const { rowCount } = await pool.query(
    `UPDATE phrase_progress p SET status='gray', stage='new', r1_ok=false, r2_ok=false,
            interval_days=0, due_at=NULL, correct_count=0, wrong_count=0,
            last_review_at=NULL, updated_at=now()
       FROM phrase_words w
      WHERE p.word_id=w.id AND p.username=$1 AND w.group_key=$2`,
    [username, groupKey],
  );
  return rowCount ?? 0;
}

export { PHRASE_GROUP_KEYS };
