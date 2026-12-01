<script setup lang="ts">
/**
 * 背词组 · 百词斩式逐卡记忆
 * 第一关：看英文词组选中文 → 第二关：看中文选英文词组
 * 两关都过 = 掌握，7 天后到期复习（间隔 7→15→30 天）；答错当场重新排队。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { get, post, errorMessage } from '@/api/client';
import { PHRASE_GROUPS, type PhraseGroup } from '@tutor/shared';

interface Props {
  /** 'all' 或某个 group_key；不传则全部 */
  group?: string;
}
const props = withDefaults(defineProps<Props>(), { group: 'all' });
const emit = defineEmits<{ (e: 'browse'): void; (e: 'home'): void }>();

interface StudyCard {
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
interface QuizOption { id: number; text: string }
interface Quiz {
  wordId: number;
  round: 1 | 2;
  prompt: string;
  hint: string;
  options: QuizOption[];
}
interface AnswerResult {
  correct: boolean;
  correctId: number;
  correctText: string;
  nextRound: 1 | 2 | 'done';
  status: string;
  stage: 'new' | 'learning' | 'mastered';
  intervalDays: number;
  dueAt: string | null;
}
interface StudyStats {
  total: number; newCount: number; learningCount: number; masteredCount: number; dueCount: number;
}

const groupLabel = computed(() =>
  props.group === 'all' ? '全部词组' : PHRASE_GROUPS.find((g) => g.key === props.group)?.label ?? '背词组',
);

const stats = ref<StudyStats>({ total: 0, newCount: 0, learningCount: 0, masteredCount: 0, dueCount: 0 });
const queue = ref<StudyCard[]>([]);
const idx = ref(0);
const quiz = ref<Quiz | null>(null);
const loading = ref(false);
const answering = ref(false);
const error = ref('');
const feedback = ref<{ correct: boolean; correctId: number; text: string; detail: string } | null>(null);
const selected = ref<number | null>(null);
const dayCount = ref(20);
const doneCount = ref(0);
const wrongCount = ref(0);
const answeredCount = ref(0);
const finished = ref(false);
const startAt = ref(0);
const elapsed = ref(0);
let timer: number | null = null;
const speakingId = ref<number | null>(null);
const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

const current = computed<StudyCard | null>(() => queue.value[idx.value] ?? null);
const progressPct = computed(() => {
  if (!queue.value.length) return 0;
  return Math.round((idx.value / queue.value.length) * 100);
});
const accuracy = computed(() => (answeredCount.value ? Math.round(((answeredCount.value - wrongCount.value) / answeredCount.value) * 100) : 0));

async function loadStats() {
  try {
    const res = await get<{ stats: StudyStats }>(`/vocab/phrase/study/stats?group=${encodeURIComponent(props.group)}`);
    stats.value = res.stats;
  } catch (err) { error.value = errorMessage(err); }
}

async function start(limit = dayCount.value) {
  loading.value = true; error.value = ''; finished.value = false;
  doneCount.value = 0; wrongCount.value = 0; answeredCount.value = 0;
  idx.value = 0; quiz.value = null; feedback.value = null; selected.value = null;
  startAt.value = Date.now(); elapsed.value = 0;
  if (timer) window.clearInterval(timer);
  timer = window.setInterval(() => { elapsed.value = Math.floor((Date.now() - startAt.value) / 1000); }, 1000);
  try {
    const res = await get<{ cards: StudyCard[] }>(
      `/vocab/phrase/study/queue?group=${encodeURIComponent(props.group)}&limit=${limit}`,
    );
    queue.value = res.cards;
    if (!queue.value.length) { finished.value = true; }
    else await loadQuestion();
  } catch (err) { error.value = errorMessage(err); }
  finally { loading.value = false; }
}

async function loadQuestion(round: 1 | 2 = 1) {
  const card = current.value;
  if (!card) return;
  quiz.value = null; feedback.value = null; selected.value = null; answering.value = false;
  try {
    const res = await get<{ quiz: Quiz }>(
      `/vocab/phrase/study/quiz?wordId=${card.id}&round=${round}`,
    );
    quiz.value = res.quiz;
  } catch (err) { error.value = errorMessage(err); }
}

/** 答错：把当前卡挪到队尾稍后再来；答对进下一关或过卡 */
async function choose(optionId: number) {
  if (!quiz.value || !current.value || answering.value || feedback.value) return;
  answering.value = true; selected.value = optionId;
  const card = current.value;
  const q = quiz.value;
  try {
    const res = await post<{ result: AnswerResult }>('/vocab/phrase/study/answer', {
      wordId: card.id, round: q.round, choiceId: optionId,
    });
    const r = res.result;
    answeredCount.value++;
    if (!r.correct) {
      wrongCount.value++;
      feedback.value = {
        correct: false,
        correctId: r.correctId,
        text: `正确答案：${r.correctText}`,
        detail: '这道题等下会再出现，再过一遍',
      };
      // 队尾重排（避免同一张卡无限连续出现）
      queue.value.push({ ...card, stage: 'learning', r1Ok: false, r2Ok: false });
    } else if (q.round === 1) {
      feedback.value = { correct: true, correctId: optionId, text: '答对了！', detail: '接下来看中文，选出对应的英文词组' };
    } else {
      doneCount.value++;
      feedback.value = {
        correct: true,
        correctId: optionId,
        text: r.stage === 'mastered' ? '掌握啦！' : '答对了！',
        detail: r.stage === 'mastered' ? `${r.intervalDays} 天后再复习一遍，记得更牢` : '继续加油',
      };
    }
  } catch (err) { error.value = errorMessage(err); }
  finally { answering.value = false; }
}

/** 反馈后进入下一张 / 下一关 */
function next() {
  if (!feedback.value || !quiz.value || !current.value) return;
  const wasCorrect = feedback.value.correct;
  const wasRound = quiz.value.round;
  // 第一轮答对 → 第二轮；其余情况（答错 / 第二轮过）→ 下一张
  const stayForRound2 = wasCorrect && wasRound === 1;
  if (!stayForRound2) idx.value++;
  if (idx.value >= queue.value.length) {
    finished.value = true;
    if (timer) { window.clearInterval(timer); timer = null; }
    loadStats();
  } else {
    // 答错重排后，当前卡已被挪走，下一张自动是队列里的卡
    loadQuestion(stayForRound2 ? 2 : 1);
  }
}

function finishEarly() {
  finished.value = true;
  if (timer) { window.clearInterval(timer); timer = null; }
  loadStats();
}

function speak(text: string, id: number) {
  if (!ttsSupported || !text) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US'; u.rate = 0.85;
  speakingId.value = id;
  u.onend = () => { speakingId.value = null; };
  u.onerror = () => { speakingId.value = null; };
  window.speechSynthesis.speak(u);
}

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60).toString().padStart(2, '0');
  const s = (sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

onMounted(() => { loadStats(); start(); });
onBeforeUnmount(() => { if (timer) window.clearInterval(timer); window.speechSynthesis?.cancel(); });
</script>

<template>
  <section class="study">
    <!-- 顶部：标题 + 视图切换 -->
    <div class="st-head">
      <div>
        <button class="st-back" type="button" @click="emit('home')">← 背词组首页</button>
        <h2 class="st-title">{{ groupLabel }} <span>· 逐卡背诵</span></h2>
      </div>
      <div class="st-switch">
        <button class="st-switch-b on" type="button">逐卡背诵</button>
        <button class="st-switch-b" type="button" @click="emit('browse')">词墙浏览</button>
      </div>
    </div>

    <!-- 总览四色卡 -->
    <div class="st-overview">
      <div class="st-ov"><b>{{ stats.total }}</b><span>词组总数</span></div>
      <div class="st-ov st-ov-new"><b>{{ stats.newCount }}</b><span>未学</span></div>
      <div class="st-ov st-ov-learn"><b>{{ stats.learningCount }}</b><span>学习中</span></div>
      <div class="st-ov st-ov-done"><b>{{ stats.masteredCount }}</b><span>已掌握</span></div>
      <div class="st-ov st-ov-due"><b>{{ stats.dueCount }}</b><span>今日待复习</span></div>
    </div>

    <div v-if="error" class="st-error">{{ error }}</div>

    <!-- 进行中 -->
    <template v-if="!finished && !loading">
      <div class="st-bar">
        <div class="st-bar-fill" :style="{ width: progressPct + '%' }" />
        <span class="st-bar-text">{{ Math.min(idx + 1, queue.length) }} / {{ queue.length }} · 已过 {{ doneCount }} · 用时 {{ fmtTime(elapsed) }}</span>
      </div>

      <div v-if="!current || !quiz" class="st-empty">题目准备中…</div>
      <div v-else class="st-card">
        <div class="st-round">
          <span :class="{ on: quiz.round === 1 }">第 1 关 · 看词选义</span>
          <span class="st-round-arrow">→</span>
          <span :class="{ on: quiz.round === 2 }">第 2 关 · 看义选词</span>
          <button class="st-quit" type="button" @click="finishEarly">结束本轮</button>
        </div>

        <div class="st-prompt-wrap">
          <div class="st-prompt-hint">{{ quiz.hint }}</div>
          <div class="st-prompt" :class="{ 'st-prompt-cn': quiz.round === 2 }">{{ quiz.prompt }}</div>
          <button
            v-if="quiz.round === 1 && ttsSupported" class="st-speak" type="button"
            title="朗读词组" @click="speak(quiz.prompt, quiz.wordId)"
          >🔊 听发音</button>
        </div>

        <div class="st-options">
          <button
            v-for="(opt, i) in quiz.options" :key="opt.id"
            class="st-option" type="button"
            :class="{
              picked: selected === opt.id,
              right: !!feedback && opt.id === feedback.correctId,
              wrong: !!feedback && selected === opt.id && !feedback.correct,
            }"
            :disabled="!!feedback || answering"
            @click="choose(opt.id)"
          >
            <span class="st-opt-key">{{ 'ABCD'[i] }}</span>
            <span class="st-opt-text">{{ opt.text }}</span>
          </button>
        </div>

        <div v-if="feedback" class="st-feedback" :class="feedback.correct ? 'ok' : 'no'">
          <div class="st-fb-main">{{ feedback.correct ? '✓ ' : '✗ ' }}{{ feedback.text }}</div>
          <div class="st-fb-sub">{{ feedback.detail }}</div>
          <button class="st-next" type="button" @click="next">
            {{ feedback.correct && quiz.round === 1 ? '进入第 2 关 →' : '下一张 →' }}
          </button>
        </div>
      </div>
    </template>

    <!-- 加载中 -->
    <div v-else-if="loading" class="st-empty">正在准备今日词组…</div>

    <!-- 结算 -->
    <div v-else class="st-finish">
      <div class="st-finish-badge">✓</div>
      <h3>本轮完成！</h3>
      <div class="st-finish-stats">
        <div><b>{{ doneCount }}</b><span>通过词组</span></div>
        <div><b>{{ accuracy }}%</b><span>正确率</span></div>
        <div><b>{{ fmtTime(elapsed) }}</b><span>用时</span></div>
      </div>
      <p class="st-finish-tip">两关都过的词组已标记掌握，<b>7 天后</b>会自动出现在「今日待复习」，间隔重复记得更牢。</p>
      <div class="st-finish-actions">
        <button class="st-primary" type="button" @click="start()">再来一轮</button>
        <button class="st-ghost" type="button" @click="emit('browse')">去词墙看看</button>
      </div>
    </div>

    <!-- 每日额度 -->
    <div class="st-daily">
      <span>每日新词量：</span>
      <button v-for="n in [10, 20, 30, 50]" :key="n" class="st-chip" :class="{ on: dayCount === n }" type="button" @click="dayCount = n; start(n)">{{ n }}</button>
      <span class="st-daily-note">到期复习的词会自动加入，不占额度</span>
    </div>
  </section>
</template>

<style scoped>
.study { padding: 4px 0 10px; }
.st-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
.st-back { padding: 6px 12px; border: 1px solid var(--line-strong); border-radius: 8px; background: var(--panel); color: var(--ink-2); font-size: 12.5px; cursor: pointer; font-family: var(--sans); }
.st-back:hover { border-color: var(--accent); color: var(--accent); }
.st-title { margin: 8px 0 0; font-family: var(--serif); font-size: 22px; color: var(--ink); }
.st-title span { font-family: var(--sans); font-size: 14px; color: var(--muted); font-weight: 400; }
.st-switch { display: flex; gap: 4px; padding: 3px; border: 1px solid var(--line); border-radius: 9px; background: var(--panel-soft); }
.st-switch-b { padding: 7px 14px; border: none; border-radius: 7px; background: transparent; color: var(--ink-2); font-size: 13px; cursor: pointer; font-family: var(--sans); }
.st-switch-b.on { background: var(--accent); color: #fff; }

.st-overview { display: grid; grid-template-columns: repeat(5, 1fr); gap: 9px; margin-bottom: 14px; }
.st-ov { padding: 12px 8px; border: 1px solid var(--line); border-radius: 10px; background: var(--panel); text-align: center; }
.st-ov b { display: block; font-size: 21px; color: var(--ink); font-family: var(--mono); }
.st-ov span { font-size: 11.5px; color: var(--muted); }
.st-ov-new b { color: #7d8782; } .st-ov-learn b { color: #a9761b; }
.st-ov-done b { color: #1e5a3c; } .st-ov-due b { color: #b8552a; }

.st-error { padding: 9px 13px; border-radius: 8px; background: var(--danger-soft); color: var(--danger); font-size: 13px; margin-bottom: 12px; }
.st-bar { position: relative; height: 26px; border-radius: 999px; background: var(--bg-deep); overflow: hidden; margin-bottom: 14px; }
.st-bar-fill { height: 100%; background: var(--accent); border-radius: 999px; transition: width .3s; opacity: .85; }
.st-bar-text { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 11.5px; color: var(--ink); font-family: var(--mono); }
.st-empty { padding: 60px 20px; text-align: center; color: var(--muted); border: 1px dashed var(--line-strong); border-radius: 14px; }

.st-card { border: 1px solid var(--line); border-radius: 16px; background: var(--panel); padding: 20px 22px 24px; box-shadow: var(--shadow-lift); }
.st-round { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 12.5px; color: var(--muted); border-bottom: 1px solid var(--line); padding-bottom: 13px; }
.st-round span.on { color: var(--accent); font-weight: 600; }
.st-round-arrow { opacity: .5; }
.st-quit { margin-left: auto; padding: 5px 11px; border: 1px solid var(--line); border-radius: 7px; background: transparent; color: var(--muted); font-size: 12px; cursor: pointer; }
.st-quit:hover { border-color: var(--danger); color: var(--danger); }
.st-prompt-wrap { text-align: center; padding: 30px 10px 24px; }
.st-prompt-hint { font-size: 12.5px; color: var(--muted); margin-bottom: 12px; }
.st-prompt { font-family: var(--serif); font-size: 34px; font-weight: 600; color: var(--ink); line-height: 1.35; word-break: break-word; }
.st-prompt-cn { font-family: var(--sans); font-size: 22px; line-height: 1.55; }
.st-speak { margin-top: 14px; padding: 7px 15px; border: 1px solid var(--line-strong); border-radius: 999px; background: var(--panel-soft); color: var(--accent); font-size: 13px; cursor: pointer; }
.st-speak:hover { border-color: var(--accent); }

.st-options { display: grid; grid-template-columns: repeat(2, 1fr); gap: 11px; }
.st-option { display: flex; align-items: flex-start; gap: 11px; text-align: left; padding: 14px 15px; min-height: 58px; border: 1px solid var(--line-strong); border-radius: 11px; background: var(--panel-soft); color: var(--ink); font-size: 14.5px; line-height: 1.5; cursor: pointer; font-family: var(--sans); transition: all .14s ease; }
.st-option:hover:not(:disabled) { border-color: var(--accent); background: var(--accent-soft); }
.st-option:disabled { cursor: default; }
.st-opt-key { flex: none; width: 23px; height: 23px; border-radius: 6px; background: var(--bg-deep); color: var(--muted); font-size: 12px; font-family: var(--mono); display: flex; align-items: center; justify-content: center; }
.st-opt-text { flex: 1; }
.st-option.picked { border-color: var(--ink-2); }
.st-option.right { border-color: #6fae87; background: #dff2e6; color: #1e5a3c; }
.st-option.wrong { border-color: #d98a7d; background: #fdeae6; color: #a33d31; }

.st-feedback { margin-top: 16px; padding: 14px 16px; border-radius: 11px; text-align: center; }
.st-feedback.ok { background: var(--accent-soft); }
.st-feedback.no { background: var(--danger-soft); }
.st-fb-main { font-size: 16px; font-weight: 600; color: var(--ink); }
.st-fb-sub { font-size: 12.5px; color: var(--muted); margin-top: 4px; }
.st-next { margin-top: 12px; padding: 9px 26px; border: none; border-radius: 9px; background: var(--accent); color: #fff; font-size: 14px; cursor: pointer; font-family: var(--sans); }

.st-finish { text-align: center; padding: 34px 20px; border: 1px solid var(--line); border-radius: 16px; background: var(--panel); }
.st-finish-badge { width: 54px; height: 54px; margin: 0 auto 12px; border-radius: 50%; background: #dff2e6; color: #1e5a3c; font-size: 26px; display: flex; align-items: center; justify-content: center; }
.st-finish h3 { margin: 0 0 18px; font-family: var(--serif); font-size: 22px; color: var(--ink); }
.st-finish-stats { display: flex; justify-content: center; gap: 36px; margin-bottom: 18px; }
.st-finish-stats b { display: block; font-size: 24px; color: var(--ink); font-family: var(--mono); }
.st-finish-stats span { font-size: 12px; color: var(--muted); }
.st-finish-tip { font-size: 13px; color: var(--muted); line-height: 1.7; max-width: 520px; margin: 0 auto 20px; }
.st-finish-actions { display: flex; justify-content: center; gap: 10px; }
.st-primary { padding: 10px 22px; border: none; border-radius: 9px; background: var(--accent); color: #fff; font-size: 14px; cursor: pointer; font-family: var(--sans); }
.st-ghost { padding: 10px 22px; border: 1px solid var(--line-strong); border-radius: 9px; background: transparent; color: var(--ink-2); font-size: 14px; cursor: pointer; font-family: var(--sans); }

.st-daily { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 16px; font-size: 12.5px; color: var(--muted); }
.st-chip { padding: 5px 12px; border: 1px solid var(--line); border-radius: 999px; background: var(--panel); color: var(--ink-2); font-size: 12px; cursor: pointer; }
.st-chip.on { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); }
.st-daily-note { margin-left: 6px; opacity: .75; }

@media (max-width: 640px) {
  .st-overview { grid-template-columns: repeat(3, 1fr); }
  .st-prompt { font-size: 27px; }
  .st-prompt-cn { font-size: 19px; }
  .st-options { grid-template-columns: 1fr; gap: 8px; }
  .st-option { min-height: 48px; padding: 11px 13px; font-size: 14px; }
  .st-finish-stats { gap: 22px; }
}
</style>
