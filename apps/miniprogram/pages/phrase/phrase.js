/** 背词组 · 完全离线的百词斩式逐卡记忆页 */
const study = require('../../utils/phraseStudy.js')

const DAY_LIMITS = [10, 20, 30, 50]

Page({
  data: {
    view: 'home', // home | study | browse
    areas: [
      { key: 'verb', label: '核心动词', sub: '同动词对比记' },
      { key: 'prep', label: '介词搭配', sub: '按引导词分' },
      { key: 'idiom', label: '习语表达', sub: '按语义场景' },
      { key: 'noun', label: '名词与兜底', sub: '其余搭配' },
    ],
    area: 'verb',
    groups: [],
    currentGroup: null,
    // 总览
    stats: { total: 0, fresh: 0, learning: 0, mastered: 0, due: 0 },
    statCards: [],
    // 逐卡
    queue: [],
    idx: 0,
    quiz: null,
    feedback: null,
    selected: null,
    done: 0,
    wrong: 0,
    answered: 0,
    accuracy: 0,
    finished: false,
    limit: 20,
    dayLimits: DAY_LIMITS,
    progressPct: 0,
    optionsView: [],
    // 词墙浏览
    browseWords: [],
    browseFilter: 'all',
    showMeaning: false,
    notice: '',
  },

  onLoad() {
    this.refreshHome()
  },

  areaOf(key) {
    if (key.indexOf('verb:') === 0) return 'verb'
    if (key.indexOf('prep:') === 0) return 'prep'
    if (key.indexOf('idiom:') === 0) return 'idiom'
    return 'noun'
  },

  refreshHome() {
    const groups = study.getGroups().filter((g) => this.areaOf(g.key) === this.data.area)
    const progress = study.loadProgress()
    groups.forEach((g) => {
      let done = 0
      study.words.forEach((w) => {
        if (w.groupKey === g.key && progress[w.id] && progress[w.id].stage !== 'new') done++
      })
      g.done = done
      g.pct = g.total ? Math.round((done / g.total) * 100) : 0
    })
    this.setData({ groups })
  },

  switchArea(e) {
    this.setData({ area: e.currentTarget.dataset.key }, () => this.refreshHome())
  },

  /** 进入某组逐卡背诵 */
  startGroup(e) {
    const key = e.currentTarget.dataset.key
    const g = study.getGroups().find((x) => x.key === key)
    this.setData({ currentGroup: g || null, view: 'study' }, () => this.startSession(this.data.limit))
  },

  startAll() {
    this.setData({ currentGroup: null, view: 'study' }, () => this.startSession(this.data.limit))
  },

  setLimit(e) {
    const limit = Number(e.currentTarget.dataset.n)
    this.setData({ limit }, () => this.startSession(limit))
  },

  startSession(limit) {
    const key = this.data.currentGroup ? this.data.currentGroup.key : 'all'
    const q = study.queue(key, limit)
    this.setData({
      queue: q, idx: 0, quiz: null, feedback: null, selected: null,
      done: 0, wrong: 0, answered: 0, accuracy: 0, finished: false, progressPct: 0, optionsView: [],
    })
    if (!q.length) {
      this.setData({ finished: true })
      this.refreshStats()
      return
    }
    this.loadQuestion(1)
    this.refreshStats()
  },

  loadQuestion(round) {
    const card = this.data.queue[this.data.idx]
    if (!card) return
    const quiz = study.makeQuiz(card.id, round)
    if (!quiz) return
    this.setData({
      quiz: {
        wordId: quiz.wordId, round: quiz.round,
        prompt: quiz.prompt, hint: quiz.hint,
        promptCls: round === 2 ? 'prompt-cn' : '',
      },
      feedback: null, selected: null, optionsView: quiz.options.map((o, i) => ({
        id: o.id, text: o.text, key: 'ABCD'[i], cls: '',
      })),
    })
  },

  choose(e) {
    if (this.data.feedback || !this.data.quiz) return
    const id = Number(e.currentTarget.dataset.id)
    const q = this.data.quiz
    const res = study.answer(q.wordId, q.round, id)
    if (!res) return
    const answered = this.data.answered + 1
    let done = this.data.done
    let wrong = this.data.wrong
    let feedback
    if (!res.correct) {
      wrong++
      feedback = {
        ok: false, main: '✗ 正确答案：' + res.correctText,
        sub: '这道题等下会再出现，再过一遍',
        nextText: '下一张 →',
      }
      // 答错：当前卡挪到队尾再来
      const queue = this.data.queue.slice()
      const card = queue[this.data.idx]
      queue.push(Object.assign({}, card, { stage: 'learning' }))
      this.setData({ queue })
    } else if (q.round === 1) {
      feedback = { ok: true, main: '✓ 答对了！', sub: '接下来看中文，选出对应的英文词组', nextText: '进入第 2 关 →' }
    } else {
      done++
      feedback = {
        ok: true,
        main: res.stage === 'mastered' ? '✓ 掌握啦！' : '✓ 答对了！',
        sub: res.stage === 'mastered' ? res.interval + ' 天后再复习一遍，记得更牢' : '继续加油',
        nextText: '下一张 →',
      }
    }
    // 高亮选项
    const optionsView = this.data.optionsView.map((o) => {
      let cls = ''
      if (o.id === res.correctId) cls = 'right'
      if (o.id === id && !res.correct) cls = 'wrong'
      if (o.id === id && res.correct) cls = 'picked'
      return Object.assign({}, o, { cls })
    })
    this.setData({
      answered, done, wrong,
      accuracy: answered ? Math.round((answered - wrong) * 100 / answered) : 0,
      feedback, selected: id, optionsView,
    })
  },

  nextCard() {
    const fb = this.data.feedback
    const q = this.data.quiz
    if (!fb || !q) return
    const stay = fb.ok && q.round === 1
    const idx = this.data.idx + (stay ? 0 : 1)
    if (idx >= this.data.queue.length) {
      this.setData({ finished: true, progressPct: 100 })
      this.refreshStats()
      return
    }
    const pct = Math.round((idx / this.data.queue.length) * 100)
    this.setData({ idx, progressPct: pct })
    this.loadQuestion(stay ? 2 : 1)
  },

  finishEarly() {
    this.setData({ finished: true })
    this.refreshStats()
  },

  restartSession() {
    this.startSession(this.data.limit)
  },

  refreshStats() {
    const key = this.data.currentGroup ? this.data.currentGroup.key : 'all'
    const s = study.stats(key)
    const cards = [
      { label: '词组总数', value: s.total, cls: '' },
      { label: '未学', value: s.fresh, cls: 'new' },
      { label: '学习中', value: s.learning, cls: 'learn' },
      { label: '已掌握', value: s.mastered, cls: 'done' },
      { label: '今日待复习', value: s.due, cls: 'due' },
    ]
    this.setData({ stats: s, statCards: cards })
  },

  goHome() {
    this.setData({ view: 'home', finished: false, quiz: null, feedback: null })
    this.refreshHome()
    this.refreshStats()
  },

  goCamera() {
    wx.navigateTo({ url: '/pages/index/index' })
  },

  /** 词墙浏览 → 回到逐卡 */
  goStudy() {
    this.setData({ view: 'study' }, () => this.startSession(this.data.limit))
  },

  /** 词墙浏览 */
  openBrowse() {
    const key = this.data.currentGroup ? this.data.currentGroup.key : 'all'
    const progress = study.loadProgress()
    const list = study.words
      .filter((w) => key === 'all' || w.groupKey === key)
      .map((w) => {
        const r = progress[w.id]
        const status = !r || r.stage === 'new' ? 'gray' : r.stage === 'mastered' ? 'green' : (r.r1 ? 'yellow' : 'red')
        return Object.assign({}, w, { status })
      })
    this.setData({ view: 'browse', browseWords: list, browseFilter: 'all', showMeaning: false })
  },

  setFilter(e) {
    this.setData({ browseFilter: e.currentTarget.dataset.key })
  },

  toggleMeaning() {
    this.setData({ showMeaning: !this.data.showMeaning })
  },

  resetCurrent() {
    const key = this.data.currentGroup ? this.data.currentGroup.key : 'all'
    wx.showModal({
      title: '确认重置',
      content: '把这一组的背诵进度清空，重新从灰词开始？词组本身不会删除。',
      success: (res) => {
        if (!res.confirm) return
        const n = study.reset(key)
        wx.showToast({ title: '已重置 ' + n + ' 条', icon: 'success' })
        this.openBrowse()
        this.refreshStats()
        this.refreshHome()
      },
    })
  },
})
