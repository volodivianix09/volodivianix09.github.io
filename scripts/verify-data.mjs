// Проверка качества базы слов: node scripts/verify-data.mjs
import { readFileSync } from 'node:fs';

const TOPICS = ['basics','people','emotions','food','travel','city','home','work','nature','body','time','tech'];
const LEVELS = ['A1','A2','B1','B2','C1'];
const POS = ['noun','verb','adjective','adverb','phrase','pronoun','preposition','conjunction','numeral','interjection'];

const words = JSON.parse(readFileSync(new URL('../src/data/words.json', import.meta.url), 'utf8'));
const errors = [];
const warn = [];
const err = (m) => errors.push(m);

if (!Array.isArray(words)) { console.error('words.json must be an array'); process.exit(1); }
if (words.length < 480) err(`too few words: ${words.length} (need >= 480)`);
if (words.length > 560) err(`too many words: ${words.length} (max 560)`);

const ids = new Set();
const ens = new Set();
const ruCount = new Map();
const byTopic = Object.fromEntries(TOPICS.map((t) => [t, []]));
const byLevel = Object.fromEntries(LEVELS.map((l) => [l, 0]));
const byPos = Object.fromEntries(POS.map((p) => [p, 0]));
const cyr = /[А-Яа-яЁё]/;
const lat = /[A-Za-z]/;
const ipaRe = /^[a-zæɑɒɔəɜɪʊʌʃʒθðŋɡɹɾʔˈˌː.()\- ]+$/i;

words.forEach((w, i) => {
  const tag = `#${i} ${w?.en ?? '???'}`;
  if (!w || typeof w !== 'object') return err(`${tag}: not an object`);
  for (const k of ['id','en','ru','pos','level','topic','ipa','exampleEn','exampleRu']) {
    if (typeof w[k] !== 'string' || !w[k].trim()) err(`${tag}: missing ${k}`);
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(w.id || '')) err(`${tag}: bad id ${w.id}`);
  if (ids.has(w.id)) err(`${tag}: duplicate id ${w.id}`); ids.add(w.id);
  const enKey = (w.en || '').toLowerCase().trim();
  if (ens.has(enKey)) err(`${tag}: duplicate en ${w.en}`); ens.add(enKey);
  if (!TOPICS.includes(w.topic)) err(`${tag}: bad topic ${w.topic}`);
  if (!LEVELS.includes(w.level)) err(`${tag}: bad level ${w.level}`);
  if (!POS.includes(w.pos)) err(`${tag}: bad pos ${w.pos}`);
  if (!cyr.test(w.ru || '')) err(`${tag}: ru has no Cyrillic: ${w.ru}`);
  if (lat.test(w.ru || '')) err(`${tag}: ru has Latin letters: ${w.ru}`);
  if ((w.ru || '').length > 42) err(`${tag}: ru too long (${w.ru.length})`);
  if (!(w.en || '').length || w.en.length > 34) err(`${tag}: bad en length`);
  if (w.en && lat.test(w.en) === false) err(`${tag}: en has no Latin`);
  if (cyr.test(w.en || '')) err(`${tag}: en has Cyrillic`);
  if (!ipaRe.test(w.ipa || '')) err(`${tag}: bad ipa "${w.ipa}"`);
  if ((w.ipa || '').length > 40) err(`${tag}: ipa too long`);
  for (const k of ['exampleEn','exampleRu']) {
    const v = w[k] || '';
    if (v.length < 12 || v.length > 95) err(`${tag}: ${k} length ${v.length}: "${v}"`);
    if (!/[.!?…"]$/.test(v.trim())) err(`${tag}: ${k} should end with punctuation: "${v}"`);
  }
  if (lat.test(w.exampleEn || '') === false) err(`${tag}: exampleEn has no Latin`);
  if (cyr.test(w.exampleEn || '')) err(`${tag}: exampleEn has Cyrillic`);
  if (cyr.test(w.exampleRu || '') === false) err(`${tag}: exampleRu has no Cyrillic`);
  if (lat.test(w.exampleRu || '')) err(`${tag}: exampleRu has Latin`);
  if (w.altRu !== undefined) {
    if (!Array.isArray(w.altRu)) err(`${tag}: altRu must be array`);
    else for (const a of w.altRu) {
      if (typeof a !== 'string' || !cyr.test(a) || lat.test(a) || a.length > 42) err(`${tag}: bad altRu "${a}"`);
    }
  }
  if (w.hint !== undefined && (typeof w.hint !== 'string' || w.hint.length > 140)) err(`${tag}: bad hint`);
  const ruKey = (w.ru || '').toLowerCase();
  ruCount.set(ruKey, (ruCount.get(ruKey) || 0) + 1);
  if (byTopic[w.topic] && !byTopic[w.topic].includes(enKey)) byTopic[w.topic].push(enKey);
  if (byLevel[w.level] !== undefined) byLevel[w.level]++;
  if (byPos[w.pos] !== undefined) byPos[w.pos]++;
});

// Семантические повторы перевода допустимы, но не массово.
for (const [ru, n] of ruCount) if (n > 2) warn.push(`ru "${ru}" used ${n} times`);

for (const t of TOPICS) {
  const list = byTopic[t];
  if (list.length < 36) err(`topic ${t}: only ${list.length} words (need >= 36)`);
  const lv = new Set(words.filter((w) => w.topic === t).map((w) => w.level));
  if (lv.size < 3) err(`topic ${t}: only levels ${[...lv].join(',')}`);
}
for (const l of LEVELS) {
  if (byLevel[l] < 50) err(`level ${l}: only ${byLevel[l]} words (need >= 50)`);
  if (byLevel[l] > 180) err(`level ${l}: too many ${byLevel[l]} (max 180)`);
}
for (const p of ['noun','verb','adjective','adverb','phrase']) {
  if (byPos[p] < 30) err(`pos ${p}: only ${byPos[p]} words (need >= 30)`);
}

console.log(`words: ${words.length}`);
console.log('by topic:', Object.fromEntries(TOPICS.map((t) => [t, byTopic[t].length])));
console.log('by level:', byLevel);
console.log('by pos:', byPos);
if (warn.length) console.log(`warnings (${warn.length}):\n` + warn.slice(0, 20).join('\n'));
if (errors.length) {
  console.error(`\nERRORS (${errors.length}):\n` + errors.slice(0, 60).join('\n'));
  process.exit(1);
}
console.log('\nOK: dataset is valid');
