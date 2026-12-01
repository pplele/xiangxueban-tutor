/**
 * 解析「专升本真题核心词组(简易版).pdf」提取的 content.md -> 结构化词组 JSON
 * 处理：页眉、跨行断词(### 续行)、多义项、行内空格
 * 输出：data/vocab/phrase-pdf-parsed.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const SRC = 'C:/Users/yitianle/AppData/Local/Temp/pdf-phrases/content.md';
const OUT = path.join(ROOT, 'data/vocab/phrase-pdf-parsed.json');

const raw = fs.readFileSync(SRC, 'utf8');
const lines = raw.split(/\r?\n/).map((l) => l.trim());

// 词性标签：phr. / phrv. / idm.（可能出现在释义开头或中间）
const TAG_RE = /(?:phr\.|phrv\.|idm\.)/g;

const items = [];
let pendingTerm = ''; // 跨行未完成的词组

function normalize(s) {
  return s
    .replace(/\s+/g, ' ') // 合并空白
    .replace(/\s*,\s*/g, ',') // 中文逗号前后空格
    .replace(/\s*(\(|\)|…|\/)\s*/g, '$1') // 括号/省略号/斜杠前后空格
    // 中文/分号后紧跟的词性标签前补空格（PDF 提取常粘连）
    .replace(/([\u4e00-\u9fa5；;])(phr\.|phrv\.|idm\.)/g, '$1 $2')
    .trim();
}

function pushItem(term, meaning) {
  term = normalize(term);
  meaning = normalize(meaning);
  if (!term || !meaning) return;
  items.push({ term, meaning, tags: [...new Set(meaning.match(TAG_RE) || [])] });
}

for (const line of lines) {
  if (!line) continue;
  if (line.startsWith('<!--')) continue;
  if (line === '单词 释义') continue;

  // ### 续行：把上一行断开的词组补全
  if (line.startsWith('### ')) {
    pendingTerm += ' ' + line.slice(4).trim();
    continue;
  }

  // 找第一个词性标签的位置
  const m = TAG_RE.exec(line);
  TAG_RE.lastIndex = 0;
  if (!m) {
    // 没有标签：可能是词组前半段（等 ### 续行或下一行释义）
    if (pendingTerm) {
      // 若上一行已成词组但本行无标签，视为释义续行，忽略
      continue;
    }
    pendingTerm = line;
    continue;
  }

  let term = (pendingTerm ? pendingTerm + ' ' : '') + line.slice(0, m.index).trim();
  const meaning = line.slice(m.index).trim();
  pushItem(term, meaning);
  pendingTerm = '';
}

// 后处理：PDF 把个别相邻词条粘连到上一条释义里（如 break down 后混入 break out）
// 用精确修补贴：仅在释义里出现 " <英文词组> phrv." 且该词组本身在 PDF 中独立存在时才拆
const KNOWN_STUCK = [
  { owner: 'break down', term: 'break out', tag: 'phrv.' },
];
const extra = [];
for (const it of items) {
  for (const s of KNOWN_STUCK) {
    if (it.term !== s.owner) continue;
    const idx = it.meaning.indexOf(` ${s.term} ${s.tag}`);
    if (idx < 0) continue;
    const tail = it.meaning.slice(idx + 1 + s.term.length).trim();
    it.meaning = normalize(it.meaning.slice(0, idx));
    extra.push({ term: s.term, meaning: normalize(tail), tags: [...new Set(tail.match(TAG_RE) || [])] });
  }
}
items.push(...extra);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(items, null, 2) + '\n');

// 统计
const tagCount = {};
for (const it of items) for (const t of it.tags) tagCount[t] = (tagCount[t] || 0) + 1;
console.log(`解析词组数: ${items.length}`);
console.log('标签分布:', tagCount);
console.log('样例前5:', JSON.stringify(items.slice(0, 5), null, 2));
console.log('样例后5:', JSON.stringify(items.slice(-5), null, 2));
