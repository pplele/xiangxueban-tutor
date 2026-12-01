import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { parseInput } from '../lib/validate';
import { badRequest, notFound } from '../lib/errors';
import { PHRASE_STATUSES } from '@tutor/shared';
import { groupStats, isValidGroup, listWords, markWord, resetGroup } from '../repos/phraseWords';
import {
  studyQueue, studyStats, makeQuiz, submitAnswer, resetStudy,
} from '../repos/phraseStudy';

const groupKeySchema = z.string().min(1).max(60).refine(isValidGroup, '不合法的词组分类');
/** 逐卡学习允许「全部」分组 */
const studyGroupSchema = z.union([groupKeySchema, z.literal('all')]);
const statusSchema = z.enum(PHRASE_STATUSES as [string, ...string[]]);
const listSchema = z.object({ group: groupKeySchema });
const markSchema = z.object({ wordId: z.number().int().positive(), status: statusSchema });
const resetSchema = z.object({ group: groupKeySchema });
const queueSchema = z.object({
  group: studyGroupSchema.default('all'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
const quizSchema = z.object({
  wordId: z.coerce.number().int().positive(),
  round: z.coerce.number().int().refine((n) => n === 1 || n === 2, 'round 只能是 1 或 2'),
});
const answerSchema = z.object({
  wordId: z.number().int().positive(),
  round: z.union([z.literal(1), z.literal(2)]),
  choiceId: z.number().int().positive(),
});
const studyResetSchema = z.object({ group: groupKeySchema });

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

  // ============ 百词斩式逐卡记忆 ============

  /** GET /vocab/phrase/study/stats - 今日总览（新词 / 学习中 / 已掌握 / 待复习） */
  app.get('/vocab/phrase/study/stats', async (request) => {
    const { group } = parseInput(z.object({ group: studyGroupSchema.default('all') }), request.query ?? {});
    return { stats: await studyStats(request.user.sub, group) };
  });

  /** GET /vocab/phrase/study/queue - 今日队列（到期复习优先 + 学习中 + 新词补足） */
  app.get('/vocab/phrase/study/queue', async (request) => {
    const { group, limit } = parseInput(queueSchema, request.query ?? {});
    return { cards: await studyQueue(request.user.sub, group, limit) };
  });

  /** GET /vocab/phrase/study/quiz - 生成一题（看英选中 / 看中选英，含同组近似干扰项） */
  app.get('/vocab/phrase/study/quiz', async (request) => {
    const { wordId, round } = parseInput(quizSchema, request.query ?? {});
    const quiz = await makeQuiz(request.user.sub, wordId, round);
    if (!quiz) throw notFound('词组不存在');
    return { quiz };
  });

  /** POST /vocab/phrase/study/answer - 提交答案并推进两轮学习状态 */
  app.post('/vocab/phrase/study/answer', async (request) => {
    const { wordId, round, choiceId } = parseInput(answerSchema, request.body);
    const result = await submitAnswer(request.user.sub, wordId, round, choiceId);
    if (!result) throw badRequest('词组不存在或不可访问');
    return { result };
  });

  /** POST /vocab/phrase/study/reset - 重置某分组的逐卡学习进度 */
  app.post('/vocab/phrase/study/reset', async (request) => {
    const { group } = parseInput(studyResetSchema, request.body);
    const reset = await resetStudy(request.user.sub, group);
    return { ok: true, reset };
  });
}
