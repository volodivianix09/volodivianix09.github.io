// Сборка базы из .tmp-data/enriched.json в src/data/topics/<topic>.json + src/data/stats.json:
// node scripts/merge-data.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, '.tmp-data', 'enriched.json');
const outDir = join(root, 'src', 'data', 'topics');
const TOPICS = ['basics', 'people', 'emotions', 'food', 'travel', 'city', 'home', 'work', 'nature', 'body', 'time', 'tech'];
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'];
const POS = ['noun', 'verb', 'adjective', 'adverb', 'phrase', 'pronoun', 'preposition', 'conjunction', 'numeral', 'interjection'];
const FIELDS = ['en', 'ru', 'pos', 'level', 'ipa'];

if (!existsSync(src)) {
  console.error('нет .tmp-data/enriched.json — сначала запусти node .tmp-data/enrich.mjs');
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });
const enriched = JSON.parse(readFileSync(src, 'utf8'));
const stats = { total: 0, topics: {} };
const byLevel = Object.fromEntries(LEVELS.map((l) => [l, 0]));
const byPos = Object.fromEntries(POS.map((p) => [p, 0]));
const problems = [];
const seenEn = new Map();
let withExamples = 0;

for (const topic of TOPICS) {
  const list = enriched[topic];
  if (!Array.isArray(list)) {
    problems.push(`нет темы ${topic}`);
    continue;
  }
  const words = list.map((raw, i) => {
    const w = {
      id: `${topic}-${String(i + 1).padStart(3, '0')}`,
      en: String(raw.en ?? '').trim(),
      ru: String(raw.ru ?? '').trim(),
    };
    if (Array.isArray(raw.altRu) && raw.altRu.length) w.altRu = raw.altRu.slice(0, 2).map(String);
    Object.assign(w, {
      pos: raw.pos,
      level: raw.level,
      topic,
      ipa: String(raw.ipa ?? '').trim(),
    });
    if (raw.exampleEn && raw.exampleRu) {
      w.exampleEn = String(raw.exampleEn).trim();
      w.exampleRu = String(raw.exampleRu).trim();
    }
    if (raw.hint) w.hint = String(raw.hint).trim();
    return w;
  });
  for (const w of words) {
    for (const field of FIELDS) if (!w[field]) problems.push(`${topic}: пустое поле ${field} у ${w.en || '???'}`);
    const key = w.en.toLowerCase();
    if (seenEn.has(key)) problems.push(`${topic}: дубль en "${w.en}" (уже в ${seenEn.get(key)})`);
    seenEn.set(key, w.id);
    if (!POS.includes(w.pos)) problems.push(`${topic}: неверный pos ${w.pos} у ${w.en}`);
    if (!LEVELS.includes(w.level)) problems.push(`${topic}: неверный level ${w.level} у ${w.en}`);
    if (w.exampleEn) withExamples += 1;
  }
  if (words.length !== 420) problems.push(`${topic}: ${words.length} слов, ожидалось 420`);

  writeFileSync(join(outDir, `${topic}.json`), '[\n' + words.map((w) => JSON.stringify(w)).join(',\n') + '\n]\n', 'utf8');
  const levels = Object.fromEntries(LEVELS.map((l) => [l, words.filter((w) => w.level === l).length]));
  stats.topics[topic] = { total: words.length, levels };
  stats.total += words.length;
  for (const w of words) {
    if (byLevel[w.level] !== undefined) byLevel[w.level] += 1;
    if (byPos[w.pos] !== undefined) byPos[w.pos] += 1;
  }
}
writeFileSync(join(root, 'src', 'data', 'stats.json'), JSON.stringify(stats, null, 2) + '\n', 'utf8');
console.log(`total: ${stats.total}, with examples: ${withExamples}`);
console.log('by level:', byLevel);
console.log('by pos:', byPos);
if (problems.length) {
  console.error(`\nPROBLEMS (${problems.length}):\n` + problems.slice(0, 30).join('\n'));
  process.exit(1);
}
console.log('OK: merged');
