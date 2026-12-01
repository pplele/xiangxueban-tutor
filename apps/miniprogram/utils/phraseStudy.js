/**
 * 背词组 · 百词斩式逐卡记忆（完全离线，数据/进度都在手机本地）
 * 第 1 关看词组选中文 → 第 2 关看中文选词组 → 两关过标记掌握，7 天后到期复习。
 * 答错当场重排队尾；复习通过间隔递增 7 → 15 → 30 天。
 */
const { words, groups } = require('../data/phrases.js')

const STORAGE_KEY = 'phraseStudy.progress.v1'
const DAY = 86400000
const INTERVALS = [7, 15, 30]

/** 分组按 order 排序，附每组词条数 */
function getGroups() {
  const count = {}
  words.forEach((w) => { count[w.groupKey] = (count[w.groupKey] || 0) + 1 })
  return groups
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((g) => Object.assign({}, g, { total: count[g.key] || 0 }))
}

/** 读取进度表：{ [id]: { stage, r1, r2, interval, dueAt, right, wrong } } */
function loadProgress() {
  try {
    return wx.getStorageSync(STORAGE_KEY) || {}
  } catch (err) {
    return {}
  }
}
function saveProgress(p) {
  try { wx.setStorageSync(STORAGE_KEY, p) } catch (err) { /* 存储满时静默 */ }
}

/** 今日总览 */
function stats(groupKey) {
  const p = loadProgress()
  let total = 0, fresh = 0, learning = 0, mastered = 0, due = 0
  const now = Date.now()
  words.forEach((w) => {
    if (groupKey && groupKey !== 'all' && w.groupKey !== groupKey) return
    total++
    const r = p[w.id]
    const stage = r ? r.stage : 'new'
    if (stage === 'mastered') {
      mastered++
      if (r.dueAt && r.dueAt <= now) due++
    } else if (stage === 'learning') learning++
    else fresh++
  })
  return { total, fresh, learning, mastered, due }
}

/** 就近取干扰项：同组优先 → 同区 → 全局，去重 */
function distractors(target, need) {
  const sameGroup = words.filter((w) => w.id !== target.id && w.groupKey === target.groupKey && w.meaning)
  const area = target.groupKey.split(':')[0]
  const sameArea = words.filter((w) => w.id !== target.id && w.groupKey.indexOf(area + ':') === 0 && w.meaning)
  const pool = sameGroup.concat(sameArea, words.filter((w) => w.id !== target.id && w.meaning))
  const seen = {}
  const out = []
  for (const w of pool) {
    const k = w.term.toLowerCase().replace(/\s+/g, '')
    if (seen[k] || out.length >= need) continue
    seen[k] = 1
    out.push(w)
  }
  return out.slice(0, need)
}

function shuffle(arr) {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const t = a[i]; a[i] = a[j]; a[j] = t
  }
  return a
}

/** 生成一题：round 1 = 看英文选中文；round 2 = 看中文选英文 */
function makeQuiz(wordId, round) {
  const target = words.find((w) => w.id === wordId)
  if (!target) return null
  const opts = shuffle([
    { id: target.id, text: round === 1 ? target.meaning : target.term },
  ].concat(distractors(target, 3).map((w) => ({
    id: w.id, text: round === 1 ? w.meaning : w.term,
  }))))
  return {
    wordId, round,
    prompt: round === 1 ? target.term : target.meaning,
    hint: round === 1 ? '看词组，选中文意思' : '看中文，选对应的英文词组',
    options: opts,
    target,
  }
}

/** 今日队列：到期复习优先 → 学习中 → 新词补足 */
function queue(groupKey, limit) {
  const p = loadProgress()
  const now = Date.now()
  const pool = words.filter((w) => !groupKey || groupKey === 'all' || w.groupKey === groupKey)
  const due = [], learning = [], fresh = []
  pool.forEach((w) => {
    const r = p[w.id]
    const s = r ? r.stage : 'new'
    if (s === 'mastered' && r.dueAt && r.dueAt <= now) due.push(w)
    else if (s === 'learning') learning.push(w)
    else if (s !== 'mastered') fresh.push(w)
  })
  return due.concat(learning, fresh).slice(0, limit)
}

/** 提交答案：返回是否答对 + 正确答案 + 下一关 */
function answer(wordId, round, choiceId) {
  const target = words.find((w) => w.id === wordId)
  if (!target) return null
  const p = loadProgress()
  const r = p[wordId] || { stage: 'new', r1: false, r2: false, interval: 0, dueAt: null, right: 0, wrong: 0 }
  const correct = choiceId === wordId
  let stage = r.stage, interval = r.interval || 0, dueAt = r.dueAt || null
  let r1 = r.r1, r2 = r.r2

  if (!correct) {
    stage = 'learning'; r1 = false; r2 = false; interval = 0; dueAt = null
    r.wrong = (r.wrong || 0) + 1
  } else if (round === 1) {
    stage = 'learning'; r1 = true; r2 = false
  } else {
    r2 = true
    r.right = (r.right || 0) + 1
    if (r1 && r2) {
      stage = 'mastered'
      // 档位用累计掌握次数推进：0→7天，1→15天，2及以上→30天
      const times = r.right || 1
      interval = times <= 1 ? INTERVALS[0] : times === 2 ? INTERVALS[1] : INTERVALS[2]
      dueAt = Date.now() + interval * DAY
    } else {
      stage = 'learning'
    }
  }
  p[wordId] = {
    stage, r1, r2, interval, dueAt,
    right: r.right || 0, wrong: r.wrong || 0,
    updatedAt: Date.now(),
  }
  saveProgress(p)
  return {
    correct, correctId: wordId,
    correctText: round === 1 ? target.meaning : target.term,
    nextRound: !correct ? 1 : round === 1 ? 2 : stage === 'mastered' ? 'done' : 1,
    stage, interval, dueAt,
  }
}

/** 重置某组进度（不传则全部） */
function reset(groupKey) {
  const p = loadProgress()
  let n = 0
  Object.keys(p).forEach((id) => {
    const w = words.find((x) => x.id === Number(id))
    if (w && (!groupKey || groupKey === 'all' || w.groupKey === groupKey)) {
      delete p[id]; n++
    }
  })
  saveProgress(p)
  return n
}

module.exports = { words, getGroups, stats, queue, makeQuiz, answer, reset, loadProgress }
