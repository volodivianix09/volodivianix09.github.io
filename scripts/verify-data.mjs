// Полная проверка базы слов: node scripts/verify-data.mjs
// Читает src/data/topics/*.json + src/data/stats.json.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const TOPICS = ['basics', 'people', 'emotions', 'food', 'travel', 'city', 'home', 'work', 'nature', 'body', 'time', 'tech'];
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'];
const POS = ['noun', 'verb', 'adjective', 'adverb', 'phrase', 'pronoun', 'preposition', 'conjunction', 'numeral', 'interjection'];
const MIN_TOTAL = 5000;
const MIN_PER_TOPIC = 400;
const MIN_BY_LEVEL = { A1: 450, A2: 800, B1: 1150, B2: 1150, C1: 850 };
const MIN_BY_POS = { noun: 1700, verb: 850, adjective: 750, adverb: 250, phrase: 300 };

const errors = [];
const warn = [];
const err = (m) => errors.push(m);

const stats = JSON.parse(readFileSync(join(root, 'src', 'data', 'stats.json'), 'utf8'));
const words = [];
const ids = new Set();
const ens = new Map();
const ruCount = new Map();
const byTopic = Object.fromEntries(TOPICS.map((t) => [t, []]));
const byLevel = Object.fromEntries(LEVELS.map((l) => [l, 0]));
const byPos = Object.fromEntries(POS.map((p) => [p, 0]));
const cyr = /[А-Яа-яЁё]/;
const lat = /[A-Za-z]/;
const ipaRe = /^[a-zæɑɒɔəɜɪʊʌʃʒθðŋɡɹɾʔˈˌː.()\- ]+$/i;
const endsPunct = /[.!?…]["'»)]?$/;

for (const topic of TOPICS) {
  const file = join(root, 'src', 'data', 'topics', `${topic}.json`);
  if (!existsSync(file)) {
    err(`нет файла темы ${topic}`);
    continue;
  }
  const arr = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(arr)) {
    err(`${topic}: не массив`);
    continue;
  }
  arr.forEach((w, i) => {
    words.push(w);
    const tag = `${topic}#${i + 1} ${w?.en ?? '???'}`;
    for (const k of ['id', 'en', 'ru', 'pos', 'level', 'topic', 'ipa']) {
      if (typeof w[k] !== 'string' || !w[k].trim()) err(`${tag}: нет поля ${k}`);
    }
    // Примеры необязательны, но если есть — должны быть оба и корректные.
    if (w.exampleEn !== undefined || w.exampleRu !== undefined) {
      for (const k of ['exampleEn', 'exampleRu']) {
        if (typeof w[k] !== 'string' || !w[k].trim()) err(`${tag}: нет поля ${k}`);
      }
    }
    if (!new RegExp(`^${topic}-\\d{3}$`).test(w.id || '')) err(`${tag}: id должен быть ${topic}-NNN, получено ${w.id}`);
    if (ids.has(w.id)) err(`${tag}: дубль id ${w.id}`);
    ids.add(w.id);
    if (w.topic !== topic) err(`${tag}: topic=${w.topic}, лежит в ${topic}`);
    const enKey = (w.en || '').toLowerCase().trim();
    if (ens.has(enKey)) err(`${tag}: дубль en (уже в ${ens.get(enKey)})`);
    ens.set(enKey, w.id);
    if (!TOPICS.includes(w.topic)) err(`${tag}: неверная тема ${w.topic}`);
    if (!LEVELS.includes(w.level)) err(`${tag}: неверный уровень ${w.level}`);
    if (!POS.includes(w.pos)) err(`${tag}: неверная часть речи ${w.pos}`);
    if (!cyr.test(w.ru || '') || lat.test(w.ru || '')) err(`${tag}: ru должно быть только кириллицей: ${w.ru}`);
    if ((w.ru || '').length > 42) err(`${tag}: ru длиннее 42`);
    if (!lat.test(w.en || '') || cyr.test(w.en || '')) err(`${tag}: en должно быть латиницей: ${w.en}`);
    if ((w.en || '').length > 34) err(`${tag}: en длиннее 34`);
    if (!/^[A-Za-z][A-Za-z' \-]*$/.test(w.en || '')) err(`${tag}: недопустимые символы в en`);
    if (!ipaRe.test(w.ipa || '') || /[/[\]]/.test(w.ipa || '') || (w.ipa || '').length > 44 || !/[a-zæɑɒɔəɜɪʊʌʃʒθðŋɡ]/i.test(w.ipa || '')) {
      err(`${tag}: неверная ipa "${w.ipa}"`);
    }
    if (typeof w.exampleEn === 'string' && typeof w.exampleRu === 'string') {
      for (const k of ['exampleEn', 'exampleRu']) {
        const v = w[k] || '';
        if (v.length < 8 || v.length > 140) err(`${tag}: ${k} длина ${v.length}`);
        if (!endsPunct.test(v.trim())) err(`${tag}: ${k} без знака в конце`);
      }
      if (!lat.test(w.exampleEn) || cyr.test(w.exampleEn)) err(`${tag}: exampleEn не на английском`);
      if (!w.exampleEn.toLowerCase().includes((w.en || '').toLowerCase())) {
        err(`${tag}: exampleEn не содержит слово дословно: "${w.exampleEn}"`);
      }
      if (!cyr.test(w.exampleRu) || lat.test(w.exampleRu)) err(`${tag}: exampleRu должно быть только кириллицей`);
    }
    if (w.altRu !== undefined) {
      if (!Array.isArray(w.altRu) || w.altRu.length > 2) err(`${tag}: altRu должен быть массивом 0–2`);
      else
        for (const a of w.altRu) {
          if (typeof a !== 'string' || !cyr.test(a) || lat.test(a) || a.length > 42) err(`${tag}: плохой altRu "${a}"`);
        }
    }
    if (w.hint !== undefined && (typeof w.hint !== 'string' || w.hint.length > 120 || !cyr.test(w.hint))) {
      err(`${tag}: плохой hint`);
    }
    // Словоформы необязательны, но если есть — 1–8 уникальных латинских форм в нижнем регистре, не равных слову.
    if (w.forms !== undefined) {
      if (!Array.isArray(w.forms) || w.forms.length < 1 || w.forms.length > 8) {
        err(`${tag}: forms должен быть массивом 1–8`);
      } else {
        const enLower = (w.en || '').toLowerCase();
        const seenForms = new Set();
        for (const f of w.forms) {
          if (typeof f !== 'string' || !/^[a-z][a-z'-]*$/.test(f)) err(`${tag}: плохая форма "${f}"`);
          else if (f === enLower) err(`${tag}: форма совпадает со словом "${f}"`);
          else if (seenForms.has(f)) err(`${tag}: дубль формы "${f}"`);
          seenForms.add(f);
        }
      }
    }
    const ruKey = (w.ru || '').toLowerCase();
    ruCount.set(ruKey, (ruCount.get(ruKey) || 0) + 1);
    if (byTopic[topic]) byTopic[topic].push(w);
    if (byLevel[w.level] !== undefined) byLevel[w.level] += 1;
    if (byPos[w.pos] !== undefined) byPos[w.pos] += 1;
  });
}

for (const [ru, n] of ruCount) if (n > 4) warn.push(`ru "${ru}" встречается ${n} раз`);

if (words.length < MIN_TOTAL) err(`мало слов: ${words.length}, нужно ≥ ${MIN_TOTAL}`);
if (words.length > 5600) err(`слишком много слов: ${words.length}`);
for (const t of TOPICS) {
  if (byTopic[t].length < MIN_PER_TOPIC) err(`тема ${t}: ${byTopic[t].length} слов (нужно ≥ ${MIN_PER_TOPIC})`);
  const lv = new Set(byTopic[t].map((w) => w.level));
  if (lv.size < 4) err(`тема ${t}: всего ${lv.size} уровней`);
}
for (const l of LEVELS) {
  if (byLevel[l] < MIN_BY_LEVEL[l]) err(`уровень ${l}: ${byLevel[l]} слов (нужно ≥ ${MIN_BY_LEVEL[l]})`);
  if (byLevel[l] > 2000) err(`уровень ${l}: слишком много (${byLevel[l]})`);
}
for (const [p, min] of Object.entries(MIN_BY_POS)) {
  if (byPos[p] < min) err(`часть речи ${p}: ${byPos[p]} слов (нужно ≥ ${min})`);
}

// Согласованность stats.json
if (stats.total !== words.length) err(`stats.total=${stats.total}, а слов ${words.length}`);
for (const t of TOPICS) {
  const st = stats.topics?.[t];
  if (!st) {
    err(`stats.json: нет темы ${t}`);
    continue;
  }
  if (st.total !== byTopic[t].length) err(`stats.json: ${t} total=${st.total}, фактически ${byTopic[t].length}`);
  for (const l of LEVELS) {
    const actual = byTopic[t].filter((w) => w.level === l).length;
    if (st.levels?.[l] !== actual) err(`stats.json: ${t}.${l}=${st.levels?.[l]}, фактически ${actual}`);
  }
}

console.log(`words: ${words.length}`);
console.log('by topic:', Object.fromEntries(TOPICS.map((t) => [t, byTopic[t].length])));
console.log('by level:', byLevel);
console.log('by pos:', byPos);
const hints = words.filter((w) => w.hint).length;
console.log(`hints: ${hints} (${Math.round((hints / Math.max(1, words.length)) * 100)}%)`);
if (warn.length) console.log(`warnings (${warn.length}):\n` + warn.slice(0, 15).join('\n'));
if (errors.length) {
  console.error(`\nERRORS (${errors.length}):\n` + errors.slice(0, 70).join('\n'));
  process.exit(1);
}
console.log('\nOK: dataset is valid');
