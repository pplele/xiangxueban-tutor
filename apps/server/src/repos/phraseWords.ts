/** 背词组：分组词表 + 灰黄绿红掌握状态的数据访问层 */
import { many, pool } from '../db/pool';
import { PHRASE_GROUP_KEYS, type PhraseStatus } from '@tutor/shared';

/** 词条对外结构 */
export interface PhraseWord {
  id: number;
  groupKey: string;
  term: string;
  meaning: string;
  tag: string;
  status: PhraseStatus;
  builtin: boolean;
}

/** 分组统计 */
export interface PhraseGroupStat {
  key: string;
  total: number;
  gray: number;
  green: number;
  yellow: number;
  red: number;
}

/** 校验 group_key 白名单 */
export function isValidGroup(key: string): boolean {
  return PHRASE_GROUP_KEYS.includes(key);
}

/** 全部分组统计（含空组），前端一次性画出卡片 */
export async function groupStats(username: string): Promise<PhraseGroupStat[]> {
  const rows = await many<{
    group_key: string; total: string; gray: string; green: string; yellow: string; red: string;
  }>(
    `SELECT w.group_key,
            count(*)::text AS total,
            count(*) FILTER (WHERE COALESCE(p.status,'gray')='gray')::text AS gray,
            count(*) FILTER (WHERE p.status='green')::text AS green,
            count(*) FILTER (WHERE p.status='yellow')::text AS yellow,
            count(*) FILTER (WHERE p.status='red')::text AS red
       FROM phrase_words w
       LEFT JOIN phrase_progress p ON p.word_id=w.id AND p.username=$1
      WHERE w.username IN ('*', $1)
      GROUP BY w.group_key`,
    [username],
  );
  const byKey = new Map(rows.map((r) => [r.group_key, r]));
  return PHRASE_GROUP_KEYS.map((key) => {
    const r = byKey.get(key);
    return {
      key,
      total: Number(r?.total ?? 0),
      gray: Number(r?.gray ?? 0),
      green: Number(r?.green ?? 0),
      yellow: Number(r?.yellow ?? 0),
      red: Number(r?.red ?? 0),
    };
  });
}

/** 取某分组全部词组，带当前账号状态 */
export async function listWords(username: string, groupKey: string): Promise<PhraseWord[]> {
  if (!isValidGroup(groupKey)) return [];
  return many<PhraseWord>(
    `SELECT w.id::int AS id, w.group_key AS "groupKey", w.term, w.meaning, w.tag,
            COALESCE(p.status,'gray') AS status,
            (w.username='*') AS builtin
       FROM phrase_words w
       LEFT JOIN phrase_progress p ON p.word_id=w.id AND p.username=$1
      WHERE w.username IN ('*', $1) AND w.group_key=$2
      ORDER BY w.sort_no, w.id`,
    [username, groupKey],
  );
}

/** 标记一个词组的掌握状态（按账号隔离） */
export async function markWord(username: string, wordId: number, status: PhraseStatus): Promise<boolean> {
  const { rowCount } = await pool.query(
    `INSERT INTO phrase_progress (username, word_id, status, updated_at)
     SELECT $1, w.id, $3, now()
       FROM phrase_words w
      WHERE w.id=$2 AND w.username IN ('*', $1)
     ON CONFLICT (username, word_id) DO UPDATE
       SET status=EXCLUDED.status, updated_at=now()`,
    [username, wordId, status],
  );
  return (rowCount ?? 0) > 0;
}

/** 重置某分组为全灰 */
export async function resetGroup(username: string, groupKey: string): Promise<number> {
  if (!isValidGroup(groupKey)) return 0;
  const { rowCount } = await pool.query(
    `DELETE FROM phrase_progress p
      USING phrase_words w
      WHERE p.word_id=w.id AND p.username=$1 AND w.group_key=$2`,
    [username, groupKey],
  );
  return rowCount ?? 0;
}
