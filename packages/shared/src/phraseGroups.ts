// 背词组：分组结构（真题核心词组 765 条，按核心动词/介词/语义场景分 40 组）
// 分组依据来自 data/vocab/phrase-category-map.json，用户可对照记忆（turn on/off/up/down 同组）

/** 一组词组（key 直接作为数据库 group_key） */
export interface PhraseGroup {
  key: string;
  label: string;
  desc: string;
  order: number;
}

/** 全部词组分组，顺序即卡片展示顺序 */
export const PHRASE_GROUPS: PhraseGroup[] = [
  // —— 核心动词族 ——
  { key: 'verb:be-do', label: 'be 系列·能力/意愿', desc: 'be able to / be about to / be willing to', order: 1 },
  { key: 'verb:be-rel', label: 'be 系列·关系/评价', desc: 'be good for / be responsible for / be similar to', order: 2 },
  { key: 'verb:be-state', label: 'be 系列·状态/来源', desc: 'be made of / be located in / be known as', order: 3 },
  { key: 'verb:take', label: 'take 系列', desc: 'take off / take up / take over / take care of 对比记', order: 4 },
  { key: 'verb:go', label: 'go 系列', desc: 'go on / go out / go through / go over 对比记', order: 5 },
  { key: 'verb:make', label: 'make 系列', desc: 'make up / make sense / make sure / make use of', order: 6 },
  { key: 'verb:have', label: 'have 系列', desc: 'have an effect on / have trouble with 等', order: 7 },
  { key: 'verb:get', label: 'get 系列', desc: 'get up / get over / get through / get rid of', order: 8 },
  { key: 'verb:look', label: 'look 系列', desc: 'look after / look for / look up / look forward to', order: 9 },
  { key: 'verb:come', label: 'come 系列', desc: 'come across / come out / come up with', order: 10 },
  { key: 'verb:give', label: 'give 系列', desc: 'give up / give in / give away / give off', order: 11 },
  { key: 'verb:bring', label: 'bring 系列', desc: 'bring about / bring up / bring out / bring back', order: 12 },
  { key: 'verb:turn', label: 'turn 系列', desc: 'turn on / turn off / turn up / turn down 对比记', order: 13 },
  { key: 'verb:break-put', label: '破坏与放置', desc: 'break/cut/burn 与 put/set/lay 系列', order: 14 },
  { key: 'verb:do-help', label: 'do/help/try 系列', desc: '做、帮助、尝试及情态动词搭配', order: 15 },
  { key: 'verb:build', label: '制作与建立', desc: 'add / apply / build / design / provide 等', order: 16 },
  { key: 'verb:acquire', label: '获得与给予', desc: 'gain / pay / receive / send / share 等', order: 17 },
  { key: 'verb:handle', label: '处理与应对', desc: 'check / deal / figure / search 等', order: 18 },
  { key: 'verb:manage', label: '设法完成/控制', desc: 'manage / succeed / prevent / stop 等', order: 19 },
  { key: 'verb:motion', label: '移动与停留', desc: 'carry / follow / stick / meet 等', order: 20 },
  { key: 'verb:locomote', label: '位移与动作', desc: 'run / escape / wake / fight 等', order: 21 },
  { key: 'verb:mind', label: '心理与认知', desc: 'think / remember / forget / prefer 等', order: 22 },
  { key: 'verb:speak', label: '言说与交流', desc: 'tell / ask / complain / communicate 等', order: 23 },
  { key: 'verb:cause', label: '使役与因果', desc: 'cause / enable / prevent / result 等', order: 24 },
  { key: 'verb:change', label: '变化与发展', desc: 'become / change / grow / happen 等', order: 25 },
  { key: 'verb:relate', label: '关联与依据', desc: 'depend / rely / compare / refer 等', order: 26 },

  // —— 介词/副词固定搭配 ——
  { key: 'prep:in', label: 'in 系列', desc: 'in addition / in advance / in detail 等', order: 27 },
  { key: 'prep:on-at', label: 'on/at/for 系列', desc: '介词开头的时间、地点、对象搭配', order: 28 },
  { key: 'prep:by-as', label: 'by/as 系列', desc: 'by means of / as a result 等', order: 29 },
  { key: 'prep:with-to', label: 'with/to/from 等介词', desc: '其余介词/副词引导的固定搭配', order: 30 },

  // —— 习语：按语义场景 ——
  { key: 'idiom:time', label: '习语·时间频率', desc: 'all the time / at once / from time to time', order: 31 },
  { key: 'idiom:cause', label: '习语·原因结果', desc: 'because of / due to / as a result / lead to', order: 32 },
  { key: 'idiom:condition', label: '习语·条件让步', desc: 'as long as / in case / even if / no matter', order: 33 },
  { key: 'idiom:scope', label: '习语·范围对照', desc: 'except for / rather than / on the contrary', order: 34 },
  { key: 'idiom:degree', label: '习语·程度比较', desc: 'more or less / at least / no more than', order: 35 },
  { key: 'idiom:quantity', label: '习语·数量计量', desc: 'a bit / a number of / dozens of / plenty of', order: 36 },
  { key: 'idiom:logic', label: '习语·逻辑列举', desc: 'such as / for example / in other words', order: 37 },
  { key: 'idiom:state', label: '习语·状态方式', desc: 'at ease / in trouble / out of date / on purpose', order: 38 },

  // —— 兜底 ——
  { key: 'phrase:noun', label: '名词性搭配', desc: 'access to sth / a reason for 等名词短语', order: 39 },
  { key: 'other', label: '其他', desc: 'PDF 解析碎片等无法归类的词条', order: 40 },
];

/** 合法 group_key 集合，用于后端校验 */
export const PHRASE_GROUP_KEYS: string[] = PHRASE_GROUPS.map((g) => g.key);

/** 掌握状态：灰（未学）/ 绿（熟悉）/ 黄（模糊）/ 红（遗忘） */
export type PhraseStatus = 'gray' | 'green' | 'yellow' | 'red';
export const PHRASE_STATUSES: PhraseStatus[] = ['gray', 'green', 'yellow', 'red'];
