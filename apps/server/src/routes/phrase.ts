import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { parseInput } from '../lib/validate';
import { notFound } from '../lib/errors';
import { PHRASE_STATUSES, PHRASE_GROUP_KEYS } from '@tutor/shared';
import { groupStats, isValidGroup, listWords, markWord, resetGroup } from '../repos/phraseWords';

const groupKeySchema = z.string().min(1).max(60).refine(isValidGroup, '不合法的词组分类');
const statusSchema = z.enum(PHRASE_STATUSES as [string, ...string[]]);
const listSchema = z.object({ group: groupKeySchema });
const markSchema = z.object({ wordId: z.number().int().positive(), status: statusSchema });
const resetSchema = z.object({ group: groupKeySchema });

/** 背词组路由：分组统计 / 词条列表 / 状态标记 / 重置 */
export async function phraseRoutes(app: FastifyInstance): Promise<void> {
  /** GET /vocab/phrase/groups - 全部分组统计 */
  app.get('/vocab/phrase/groups', async (request) => {
    return { groups: await groupStats(request.user.sub) };
  });

  /** GET /vocab/phrase/words?group= - 某分组词组（含当前账号状态） */
  app.get('/vocab/phrase/words', async (request) => {
    const { group } = parseInput(listSchema, request.query ?? {});
    return { words: await listWords(request.user.sub, group) };
  });

  /** POST /vocab/phrase/mark - 标记掌握状态 */
  app.post('/vocab/phrase/mark', async (request) => {
    const { wordId, status } = parseInput(markSchema, request.body);
    const ok = await markWord(request.user.sub, wordId, status as 'gray' | 'green' | 'yellow' | 'red');
    if (!ok) throw notFound('词组不存在');
    return { ok: true };
  });

  /** POST /vocab/phrase/reset - 重置某分组为全灰 */
  app.post('/vocab/phrase/reset', async (request) => {
    const { group } = parseInput(resetSchema, request.body);
    const reset = await resetGroup(request.user.sub, group);
    return { ok: true, reset };
  });
}
