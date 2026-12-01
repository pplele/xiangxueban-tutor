<script setup lang="ts">
/**
 * 背词组：真题核心词组 765 条（PDF 导入），按核心动词/介词/语义场景分 40 组。
 * 用「灰 → 绿 → 黄 → 红」记忆法；同一动词的词组归一组（turn on/off/up/down 对比记）。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { get, post, errorMessage } from '@/api/client';
import {
  PHRASE_GROUPS, type PhraseStatus, type PhraseGroup,
} from '@tutor/shared';
import PhraseStudy from './PhraseStudy.vue';

type View = 'home' | 'group' | 'study';
type Area = 'verb' | 'prep' | 'idiom' | 'noun';
type Filter = 'all' | 'gray' | 'green' | 'yellow' | 'red';

interface PhraseWord {
  id: number;
  groupKey: string;
  term: string;
  meaning: string;
  tag: string;
  status: PhraseStatus;
  builtin: boolean;
}
interface GroupStat {
  key: string; total: number; gray: number; green: number; yellow: number; red: number;
}

/** 四大区，对应截图的「教材单词 / 题目单词」分区切换 */
const AREAS: { key: Area; label: string; sub: string }[] = [
  { key: 'verb', label: '核心动词', sub: '同动词对比记' },
  { key: 'prep', label: '介词搭配', sub: '按引导词分' },
  { key: 'idiom', label: '习语表达', sub: '按语义场景' },
  { key: 'noun', label: '名词与兜底', sub: '其余搭配' },
];

const area = ref<Area>('verb');
const view = ref<View>('home');
const studyGroup = ref<string>('all');
const current = ref<PhraseGroup | null>(null);
const stats = ref<GroupStat[]>([]);
const words = ref<PhraseWord[]>([]);
const loading = ref(false);
const error = ref('');
const notice = ref('');
const filter = ref<Filter>('all');
const showMeaning = ref(false);
const query = ref('');
const speakingId = ref<number | null>(null);

function areaOf(key: string): Area {
  if (key.startsWith('verb:')) return 'verb';
  if (key.startsWith('prep:')) return 'prep';
  if (key.startsWith('idiom:')) return 'idiom';
  return 'noun';
}

/** 当前区显示的分组 */
const groups = computed<PhraseGroup[]>(() =>
  PHRASE_GROUPS.filter((g) => areaOf(g.key) === area.value).sort((a, b) => a.order - b.order),
);

function statOf(key: string): GroupStat {
  return stats.value.find((s) => s.key === key) ?? { key, total: 0, gray: 0, green: 0, yellow: 0, red: 0 };
}
function progress(s: GroupStat): number {
  if (!s.total) return 0;
  return Math.round(((s.green + s.yellow + s.red) / s.total) * 100);
}

async function loadStats() {
  try {
    const res = await get<{ groups: GroupStat[] }>('/vocab/phrase/groups');
    stats.value = res.groups;
  } catch (err) { error.value = errorMessage(err); }
}

/** 点分组卡片 → 直接进入逐卡背诵（百词斩式） */
function openGroup(g: PhraseGroup) {
  studyGroup.value = g.key;
  view.value = 'study';
}

/** 词墙浏览入口 */
async function browseGroup(g: PhraseGroup | null) {
  if (!g) { view.value = 'home'; return; }
  current.value = g;
  view.value = 'group';
  filter.value = 'all';
  query.value = '';
  await loadWords();
}

function startStudyAll() {
  studyGroup.value = 'all';
  view.value = 'study';
}

function studyThisGroup() {
  if (current.value) { studyGroup.value = current.value.key; view.value = 'study'; }
}

async function loadWords() {
  if (!current.value) return;
  loading.value = true; error.value = '';
  try {
    const res = await get<{ words: PhraseWord[] }>(`/vocab/phrase/words?group=${encodeURIComponent(current.value.key)}`);
    words.value = res.words;
  } catch (err) { error.value = errorMessage(err); }
  finally { loading.value = false; }
}

function goHome() {
  view.value = 'home';
  current.value = null;
  notice.value = '';
  loadStats();
}

const filtered = computed(() => {
  let list = words.value;
  if (filter.value !== 'all') list = list.filter((w) => w.status === filter.value);
  const q = query.value.trim().toLowerCase();
  if (q) list = list.filter((w) => w.term.toLowerCase().includes(q) || w.meaning.toLowerCase().includes(q));
  return list;
});

const counts = computed(() => ({
  total: words.value.length,
  gray: words.value.filter((w) => w.status === 'gray').length,
  green: words.value.filter((w) => w.status === 'green').length,
  yellow: words.value.filter((w) => w.status === 'yellow').length,
  red: words.value.filter((w) => w.status === 'red').length,
}));

// 四色循环：灰→绿→黄→红→灰
const CYCLE: PhraseStatus[] = ['gray', 'green', 'yellow', 'red'];
const pending = new Map<number, PhraseStatus>();
let flushTimer: number | null = null;

async function flush() {
  flushTimer = null;
  const batch = [...pending.entries()];
  pending.clear();
  let failed = false;
  for (const [wordId, status] of batch) {
    try { await post('/vocab/phrase/mark', { wordId: Number(wordId), status }); }
    catch (err) { error.value = errorMessage(err); failed = true; }
  }
  if (!failed) await loadStats();
}

function onClick(w: PhraseWord) {
  const i = CYCLE.indexOf(w.status);
  w.status = CYCLE[(i + 1) % CYCLE.length];
  pending.set(w.id, w.status);
  if (flushTimer) window.clearTimeout(flushTimer);
  flushTimer = window.setTimeout(flush, 260);
}

async function markVisible(status: PhraseStatus) {
  const targets = filtered.value.filter((w) => w.status !== status);
  if (!targets.length) return;
  if (flushTimer) { window.clearTimeout(flushTimer); flushTimer = null; }
  pending.clear();
  for (const w of targets) { w.status = status; pending.set(w.id, status); }
  await flush();
  notice.value = `已把 ${targets.length} 条词组标为${STATUS_LABEL[status]}`;
  setTimeout(() => { notice.value = ''; }, 2600);
}

const STATUS_LABEL: Record<PhraseStatus, string> = {
  gray: '灰色（未学）', green: '熟悉', yellow: '模糊', red: '遗忘',
};
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'gray', label: '灰色未学' },
  { key: 'green', label: '熟悉' },
  { key: 'yellow', label: '模糊' },
  { key: 'red', label: '遗忘' },
];

async function resetGroup() {
  if (!current.value) return;
  if (!window.confirm(`把「${current.value.label}」的掌握状态全部重置为灰色？词组本身不会删除。`)) return;
  try {
    await post('/vocab/phrase/reset', { group: current.value.key });
    await loadWords(); await loadStats();
    notice.value = '已重置为全灰，可以重新做一轮';
    setTimeout(() => { notice.value = ''; }, 2600);
  } catch (err) { error.value = errorMessage(err); }
}

const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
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

onMounted(loadStats);
onBeforeUnmount(() => { if (flushTimer) window.clearTimeout(flushTimer); window.speechSynthesis?.cancel(); });
</script>

<template>
  <section class="phrase">
    <!-- ========== 逐卡背诵（百词斩式） ========== -->
    <PhraseStudy
      v-if="view === 'study'"
      :group="studyGroup"
      @home="goHome"
      @browse="studyGroup === 'all' ? goHome() : browseGroup(PHRASE_GROUPS.find((g) => g.key === studyGroup) ?? null)"
    />

    <!-- ========== 首页：四大区 + 分组卡片网格 ========== -->
    <template v-else-if="view === 'home'">
      <div class="pg-study-entry">
        <div class="pg-study-copy">
          <b>逐卡背诵 · 百词斩式</b>
          <span>看词组选中文 → 看中文选词组，两关都过标记掌握，7 天后再复习</span>
        </div>
        <button class="pg-study-btn" type="button" @click="startStudyAll">开始背诵全部 →</button>
      </div>

      <div class="pg-area-tabs">
        <button
          v-for="a in AREAS" :key="a.key"
          class="pg-area-tab" :class="{ on: area === a.key }" type="button"
          @click="area = a.key"
        >
          {{ a.label }} <span class="pg-area-sub">{{ a.sub }}</span>
        </button>
      </div>

      <div class="pg-grid">
        <button v-for="g in groups" :key="g.key" class="pg-card" type="button" @click="openGroup(g)">
          <div class="pg-card-top">
            <span class="pg-card-label">{{ g.label }}</span>
            <span class="pg-card-count">{{ statOf(g.key).total }} 条</span>
          </div>
          <div class="pg-card-desc">{{ g.desc }}</div>
          <div class="pg-card-bar"><div class="pg-card-bar-fill" :style="{ width: progress(statOf(g.key)) + '%' }" /></div>
          <div class="pg-card-dots">
            <span class="pg-dot pg-dot-green" />{{ statOf(g.key).green }}
            <span class="pg-dot pg-dot-yellow" />{{ statOf(g.key).yellow }}
            <span class="pg-dot pg-dot-red" />{{ statOf(g.key).red }}
            <span class="pg-card-gray">灰 {{ statOf(g.key).gray }}</span>
          </div>
          <div class="pg-card-foot">{{ statOf(g.key).total ? `已过 ${progress(statOf(g.key))}%` : '暂无词组' }} <span aria-hidden="true">背诵 →</span></div>
        </button>
      </div>

      <p class="pg-tip">同一动词的词组归在一组，点进去逐卡背诵（如 turn on / turn off / turn up / turn down 都在「turn 系列」）。想快速浏览或手动标记，可进组后切到「词墙浏览」。</p>
    </template>

    <!-- ========== 词组墙：某一分组 ========== -->
    <template v-else-if="current">
      <div class="pg-back-wrap">
        <button class="pg-back" type="button" @click="goHome">← 返回背词组</button>
        <span class="pg-current-title">{{ current.label }}</span>
        <span class="pg-current-desc">{{ current.desc }}</span>
        <button class="pg-study-inline" type="button" @click="studyThisGroup">▶ 开始逐卡背诵</button>
      </div>

      <div class="pg-stats">
        <div class="pg-stat"><b>{{ counts.total }}</b><span>总词组</span></div>
        <div class="pg-stat pg-s-gray"><b>{{ counts.gray }}</b><span>灰色未学</span></div>
        <div class="pg-stat pg-s-green"><b>{{ counts.green }}</b><span>熟悉</span></div>
        <div class="pg-stat pg-s-yellow"><b>{{ counts.yellow }}</b><span>模糊</span></div>
        <div class="pg-stat pg-s-red"><b>{{ counts.red }}</b><span>遗忘</span></div>
      </div>

      <div class="pg-toolbar">
        <div class="pg-filters">
          <button v-for="f in FILTERS" :key="f.key" class="pg-chip" :class="{ on: filter === f.key }" type="button" @click="filter = f.key">
            {{ f.label }}<span v-if="f.key !== 'all'" class="pg-chip-n">{{ counts[f.key as 'gray'|'green'|'yellow'|'red'] }}</span>
          </button>
        </div>
        <div class="pg-actions">
          <input v-model="query" class="pg-search" type="search" placeholder="搜词组 / 释义…" />
          <button class="pg-btn" :class="{ on: showMeaning }" type="button" @click="showMeaning = !showMeaning">{{ showMeaning ? '隐藏释义' : '显示释义' }}</button>
          <button class="pg-btn" type="button" @click="resetGroup">重置本组</button>
        </div>
      </div>

      <div class="pg-bulk">
        <span>把当前列表一键标为：</span>
        <button type="button" class="pg-bulk-b pg-bulk-green" @click="markVisible('green')">全熟悉</button>
        <button type="button" class="pg-bulk-b pg-bulk-yellow" @click="markVisible('yellow')">全模糊</button>
        <button type="button" class="pg-bulk-b pg-bulk-red" @click="markVisible('red')">全遗忘</button>
        <button type="button" class="pg-bulk-b" @click="markVisible('gray')">全回灰</button>
      </div>

      <div v-if="notice" class="pg-notice">{{ notice }}</div>
      <div v-if="error" class="pg-error">{{ error }}</div>

      <div v-if="loading" class="pg-empty">加载中…</div>
      <div v-else-if="!words.length" class="pg-empty">这一组还没有词组。</div>
      <div v-else-if="!filtered.length" class="pg-empty">这个筛选下没有词组，换个筛选或清空搜索看看。</div>

      <div v-else class="pg-wall">
        <div
          v-for="w in filtered" :key="w.id"
          class="pg-word" :class="['pg-' + w.status]"
          :title="showMeaning ? w.meaning : '单击切换掌握状态；点喇叭朗读'"
          @click="onClick(w)"
        >
          <span class="pg-word-term">{{ w.term }}</span>
          <span class="pg-word-tag">{{ w.tag }}</span>
          <span v-if="showMeaning && w.meaning" class="pg-word-meaning">{{ w.meaning }}</span>
          <button class="pg-word-speak" type="button" title="朗读" @click.stop="speak(w.term, w.id)">🔊</button>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.phrase { padding: 4px 0 10px; }
.pg-study-entry { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; padding: 16px 18px; margin-bottom: 16px; border: 1px solid var(--accent); border-radius: 12px; background: var(--accent-soft); }
.pg-study-copy { display: flex; flex-direction: column; gap: 5px; }
.pg-study-copy b { font-family: var(--serif); font-size: 16px; color: var(--ink); }
.pg-study-copy span { font-size: 12.5px; color: var(--muted); }
.pg-study-btn { padding: 10px 18px; border: none; border-radius: 9px; background: var(--accent); color: #fff; font-size: 13.5px; cursor: pointer; font-family: var(--sans); white-space: nowrap; }
.pg-study-inline { margin-left: auto; padding: 7px 14px; border: 1px solid var(--accent); border-radius: 8px; background: var(--accent-soft); color: var(--accent); font-size: 12.5px; cursor: pointer; font-family: var(--sans); }
.pg-study-inline:hover { background: var(--accent); color: #fff; }
.pg-area-tabs { display: flex; gap: 10px; margin-bottom: 16px; flex-wrap: wrap; }
.pg-area-tab {
  padding: 12px 20px; border: 1px solid var(--line-strong); border-radius: 10px;
  background: var(--panel); color: var(--ink-2); font-family: var(--sans); font-size: 15px;
  font-weight: 600; cursor: pointer; transition: all .16s ease;
}
.pg-area-tab:hover { border-color: var(--accent); }
.pg-area-tab.on { background: var(--accent); border-color: var(--accent); color: #fff; box-shadow: var(--shadow-lift); }
.pg-area-sub { display: block; font-size: 11.5px; font-weight: 400; opacity: .75; margin-top: 3px; }

.pg-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 12px; }
.pg-card {
  text-align: left; padding: 15px 16px 13px; border: 1px solid var(--line);
  border-radius: 12px; background: var(--panel); cursor: pointer; font-family: var(--sans);
  transition: border-color .16s ease, box-shadow .16s ease, transform .1s ease;
}
.pg-card:hover { border-color: var(--accent); box-shadow: var(--shadow-lift); transform: translateY(-2px); }
.pg-card-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.pg-card-label { font-family: var(--serif); font-size: 17px; font-weight: 600; color: var(--ink); }
.pg-card-count { font-size: 12px; color: var(--muted); white-space: nowrap; }
.pg-card-desc { font-size: 11.5px; color: var(--muted); line-height: 1.5; margin: 7px 0 0; min-height: 34px; }
.pg-card-bar { height: 5px; border-radius: 999px; background: var(--bg-deep); margin: 9px 0; overflow: hidden; }
.pg-card-bar-fill { height: 100%; background: var(--accent); border-radius: 999px; transition: width .3s; }
.pg-card-dots { display: flex; align-items: center; gap: 5px; font-size: 12px; color: var(--ink-2); }
.pg-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; margin-left: 6px; }
.pg-dot:first-child { margin-left: 0; }
.pg-dot-green { background: #8cc6a4; } .pg-dot-yellow { background: #e8c46a; } .pg-dot-red { background: #e39a8d; }
.pg-card-gray { margin-left: auto; color: var(--muted); }
.pg-card-foot { margin-top: 11px; padding-top: 9px; border-top: 1px solid var(--line); font-size: 11.5px; color: var(--muted); display: flex; justify-content: space-between; }
.pg-tip { margin: 16px 0 0; font-size: 12.5px; color: var(--muted); line-height: 1.7; }

.pg-back-wrap { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; }
.pg-back { padding: 7px 14px; border: 1px solid var(--line-strong); border-radius: 8px; background: var(--panel); color: var(--ink-2); font-size: 13px; cursor: pointer; font-family: var(--sans); }
.pg-back:hover { border-color: var(--accent); color: var(--accent); }
.pg-current-title { font-family: var(--serif); font-size: 20px; color: var(--ink); font-weight: 600; }
.pg-current-desc { font-size: 12px; color: var(--muted); }

.pg-stats { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-bottom: 16px; }
.pg-stat { padding: 12px 10px; border: 1px solid var(--line); border-radius: 10px; background: var(--panel); text-align: center; }
.pg-stat b { display: block; font-size: 21px; color: var(--ink); font-family: var(--mono); }
.pg-stat span { font-size: 11.5px; color: var(--muted); }
.pg-s-gray b { color: #7d8782; } .pg-s-green b { color: #1e5a3c; } .pg-s-yellow b { color: #a9761b; } .pg-s-red b { color: #a83c33; }

.pg-toolbar { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
.pg-filters { display: flex; gap: 6px; flex-wrap: wrap; }
.pg-chip { padding: 6px 12px; border: 1px solid var(--line); border-radius: 999px; background: var(--panel); color: var(--ink-2); font-size: 12.5px; cursor: pointer; font-family: var(--sans); }
.pg-chip.on { background: var(--accent); border-color: var(--accent); color: #fff; }
.pg-chip-n { margin-left: 6px; opacity: .7; font-family: var(--mono); font-size: 11px; }
.pg-actions { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.pg-search { padding: 7px 11px; border: 1px solid var(--line); border-radius: 8px; background: var(--panel); color: var(--ink); font-size: 12.5px; width: 170px; font-family: var(--sans); }
.pg-btn { padding: 7px 13px; border: 1px solid var(--line-strong); border-radius: 8px; background: var(--panel); color: var(--ink-2); font-size: 12.5px; cursor: pointer; font-family: var(--sans); white-space: nowrap; }
.pg-btn:hover { border-color: var(--accent); color: var(--accent); }
.pg-btn.on { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); }

.pg-bulk { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 12px; color: var(--muted); margin-bottom: 12px; }
.pg-bulk-b { padding: 4px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel-soft); color: var(--ink-2); cursor: pointer; font-size: 12px; }
.pg-bulk-green:hover { border-color: #8cc6a4; color: #1e5a3c; }
.pg-bulk-yellow:hover { border-color: #e8c46a; color: #a9761b; }
.pg-bulk-red:hover { border-color: #e39a8d; color: #a83c33; }

.pg-notice, .pg-error { padding: 9px 14px; border-radius: 8px; font-size: 13px; margin-bottom: 12px; }
.pg-notice { background: var(--accent-soft); color: var(--accent-dark); }
.pg-error { background: var(--danger-soft); color: var(--danger); }
.pg-empty { padding: 46px 20px; text-align: center; color: var(--muted); font-size: 14px; border: 1px dashed var(--line-strong); border-radius: 12px; }

.pg-wall { display: flex; flex-wrap: wrap; gap: 7px; padding: 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--panel-soft); }
.pg-word {
  position: relative; display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap;
  padding: 7px 12px; border: 1px solid var(--line-strong); border-radius: 8px;
  background: var(--panel); color: #55605b; font-size: 13.5px; line-height: 1.35;
  cursor: pointer; user-select: none; font-family: var(--sans);
  transition: background .12s, border-color .12s, transform .08s;
}
.pg-word:hover { transform: translateY(-1px); border-color: var(--ink-2); }
.pg-word-term { font-weight: 500; }
.pg-word-tag { font-size: 10px; padding: 1px 5px; border-radius: 4px; background: var(--blue-soft); color: var(--blue); }
.pg-word-meaning { color: var(--muted); font-size: 11.5px; }
.pg-word-speak { border: none; background: transparent; cursor: pointer; font-size: 11px; padding: 0 2px; opacity: .45; line-height: 1; }
.pg-word-speak:hover { opacity: 1; }
.pg-gray { background: var(--panel); border-color: var(--line-strong); color: #55605b; }
.pg-green { background: #dff2e6; border-color: #8cc6a4; color: #1e5a3c; }
.pg-yellow { background: #fdf1cc; border-color: #e8c46a; color: #6b4d0d; }
.pg-red { background: #fdeae6; border-color: #e39a8d; color: #a33d31; }

@media (max-width: 640px) {
  .pg-stats { grid-template-columns: repeat(3, 1fr); }
  .pg-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; }
  .pg-card { padding: 12px; }
  .pg-wall { padding: 11px; gap: 6px; }
  .pg-word { font-size: 12.5px; padding: 6px 9px; }
  .pg-toolbar { align-items: stretch; }
  .pg-actions { width: 100%; }
  .pg-search { flex: 1; width: auto; }
}
</style>
