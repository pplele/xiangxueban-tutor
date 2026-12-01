/**
 * 背词组种子导入：phrase-pdf-parsed.json（765 条）+ phrase-category-map.json（分类映射）
 * 幂等：按 (username, group_key, lower(term)) 去重，重跑不会重复。
 * 用法：node scripts/vocab/import-phrase-seed.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const WORDS = path.join(ROOT, 'data/vocab/phrase-pdf-parsed.json');
const MAP = path.join(ROOT, 'data/vocab/phrase-category-map.json');

function loadEnv() {
  const env = {};
  for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i.exec(line);
    if (m && !m[1].startsWith('#')) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return env;
}

function dbConfig(env) {
  if (env.DATABASE_URL) return { connectionString: env.DATABASE_URL };
  return {
    host: env.PGHOST || 'localhost', port: Number(env.PGPORT || 5432),
    user: env.PGUSER || 'tutor', password: env.PGPASSWORD || 'tutor',
    database: env.PGDATABASE || 'tutor',
  };
}

async function main() {
  const words = JSON.parse(fs.readFileSync(WORDS, 'utf8'));
  const map = JSON.parse(fs.readFileSync(MAP, 'utf8'));
  const owner = process.env.REVIEW_SEED_OWNER || '*';
  const env = loadEnv();
  const client = new pg.Client(dbConfig(env));
  await client.connect();
  let inserted = 0, missing = 0;
  try {
    await client.query('BEGIN');
    for (let i = 0; i < words.length; i++) {
      const it = words[i];
      const group = map[it.term];
      if (!group) { missing++; continue; }
      const tag = it.tags?.[0] || 'phr.';
      const { rowCount } = await client.query(
        `INSERT INTO phrase_words (username, group_key, term, meaning, tag, sort_no)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (username, group_key, lower(term)) DO NOTHING`,
        [owner, group, it.term, it.meaning, tag, i + 1],
      );
      inserted += rowCount ?? 0;
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    await client.end();
  }
  console.log(`完成：新增 ${inserted} 条 / 文件 ${words.length} 条，未映射 ${missing} 条（owner=${owner}）。`);
}
main().catch((e) => { console.error(e); process.exit(1); });
