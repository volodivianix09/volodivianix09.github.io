// Проверка партии карточек темы: node scripts/verify-entries.mjs <topic>
// Читает .tmp-data/entries-<topic>-*.json и проверяет структуру, квоты, дубликаты, вхождение слова в пример.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const topic = process.argv[2];
const TOPICS = ['basics','people','emotions','food','travel','city','home','work','nature','body','time','tech'];
const LEVELS = ['A1','A2','B1','B2','C1'];
const POS = ['noun','verb','adjective','adverb','phrase','pronoun','preposition','conjunction','numeral','interjection'];
if (!TOPICS.includes(topic)) { console.error('usage: node scripts/verify-entries.mjs <topic>'); process.exit(1); }

const dir = join(root, '.tmp-data');
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith(`entries-${topic}-`) && f.endsWith('.json')).sort() : [];
if (!files.length) { console.error(`нет файлов entries-${topic}-*.json`); process.exit(1); }

const errors = [];
const cyr = /[А-Яа-яЁё]/;
const lat = /[A-Za-z]/;
const ipaRe = /^[a-zæɑɒɔəɜɪʊʌʃʒθðŋɡɹɾʔˈˌː.()\- ]+$/i;
const endsPunct = /[.!?…]["'»)]?$/;
let all = [];
for (const f of files) {
  let arr;
  try { arr = JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch (e) { errors.push(`${f}: невалидный JSON (${e.message})`); continue; }
  if (!Array.isArray(arr)) { errors.push(`${f}: должен быть массив`); continue; }
  arr.forEach((w, i) => all.push({ ...w, __src: `${f}#${i + 1}` }));
}

const ens = new Map();
const rus = new Map();
const byLevel = Object.fromEntries(LEVELS.map((l) => [l, 0]));
const byPos = Object.fromEntries(POS.map((p) => [p, 0]));
let hints = 0;

for (const w of all) {
  const tag = `${w.__src} ${w.en ?? '???'}`;
  for (const k of ['en', 'ru', 'pos', 'level', 'ipa', 'exampleEn', 'exampleRu']) {
    if (typeof w[k] !== 'string' || !w[k].trim()) errors.push(`${tag}: нет поля ${k}`);
  }
  if (typeof w.en === 'string') {
    const key = w.en.toLowerCase().trim();
    if (ens.has(key)) errors.push(`${tag}: дубль en (уже в ${ens.get(key)})`); else ens.set(key, tag);
    if (w.en.length > 34) errors.push(`${tag}: en длиннее 34 (${w.en.length})`);
    if (cyr.test(w.en)) errors.push(`${tag}: кириллица в en`);
    if (!/^[A-Za-z][A-Za-z' \-]*$/.test(w.en)) errors.push(`${tag}: недопустимые символы в en "${w.en}"`);
  }
  if (typeof w.ru === 'string') {
    const key = w.ru.toLowerCase().trim();
    if (!cyr.test(w.ru)) errors.push(`${tag}: ru без кириллицы: ${w.ru}`);
    if (lat.test(w.ru)) errors.push(`${tag}: латиница в ru: ${w.ru}`);
    if (w.ru.length > 42) errors.push(`${tag}: ru длиннее 42 (${w.ru.length}): ${w.ru}`);
    if (rus.has(key)) errors.push(`${tag}: дубль ru "${w.ru}" (уже в ${rus.get(key)})`); else rus.set(key, tag);
  }
  if (!POS.includes(w.pos)) errors.push(`${tag}: неверный pos ${w.pos}`); else byPos[w.pos]++;
  if (!LEVELS.includes(w.level)) errors.push(`${tag}: неверный level ${w.level}`); else byLevel[w.level]++;
  if (w.topic !== undefined && w.topic !== topic) errors.push(`${tag}: topic=${w.topic}, ожидалось ${topic}`);
  if (w.id !== undefined) errors.push(`${tag}: поле id не нужно (его присвоит сборка)`);
  if (typeof w.ipa === 'string') {
    if (/[/[\]]/.test(w.ipa) || !ipaRe.test(w.ipa)) errors.push(`${tag}: неверная ipa "${w.ipa}"`);
    if (w.ipa.length > 44) errors.push(`${tag}: ipa длиннее 44`);
  }
  if (w.altRu !== undefined) {
    if (!Array.isArray(w.altRu) || w.altRu.length > 2) errors.push(`${tag}: altRu должен быть массивом 0–2`);
    else for (const a of w.altRu) {
      if (typeof a !== 'string' || !cyr.test(a) || lat.test(a) || a.length > 42) errors.push(`${tag}: плохой altRu "${a}"`);
    }
  }
  if (typeof w.exampleEn === 'string') {
    if (w.exampleEn.length < 12 || w.exampleEn.length > 110) errors.push(`${tag}: длина exampleEn ${w.exampleEn.length}`);
    if (!endsPunct.test(w.exampleEn.trim())) errors.push(`${tag}: exampleEn без знака в конце: "${w.exampleEn}"`);
    if (cyr.test(w.exampleEn) || !lat.test(w.exampleEn)) errors.push(`${tag}: exampleEn должен быть на английском`);
    if (/\n/.test(w.exampleEn)) errors.push(`${tag}: перенос строки в exampleEn`);
    if (typeof w.en === 'string' && !w.exampleEn.toLowerCase().includes(w.en.toLowerCase())) {
      errors.push(`${tag}: exampleEn не содержит слово дословно: "${w.exampleEn}"`);
    }
  }
  if (typeof w.exampleRu === 'string') {
    if (w.exampleRu.length < 8 || w.exampleRu.length > 140) errors.push(`${tag}: длина exampleRu ${w.exampleRu.length}`);
    if (!endsPunct.test(w.exampleRu.trim())) errors.push(`${tag}: exampleRu без знака в конце`);
    if (lat.test(w.exampleRu)) errors.push(`${tag}: латиница в exampleRu: ${w.exampleRu}`);
    if (!cyr.test(w.exampleRu)) errors.push(`${tag}: exampleRu без кириллицы`);
  }
  if (w.hint !== undefined) {
    hints++;
    if (typeof w.hint !== 'string' || w.hint.length > 120 || w.hint.length < 8) errors.push(`${tag}: плохая длина hint`);
    else if (!cyr.test(w.hint)) errors.push(`${tag}: hint без кириллицы`);
  }
}

console.log(`files: ${files.join(', ')}`);
console.log(`entries: ${all.length}`);
console.log('by level:', byLevel);
console.log('by pos:', byPos);
console.log(`hints: ${hints} (${all.length ? Math.round((hints / all.length) * 100) : 0}%)`);

if (errors.length) {
  console.error(`\nERRORS (${errors.length}):\n` + errors.slice(0, 50).join('\n'));
  process.exit(1);
}
if (all.length !== 420) console.error(`\nВНИМАНИЕ: карточек ${all.length}, должно быть 420 (6 файлов × 70).`);
console.log('\nOK: entries valid');
