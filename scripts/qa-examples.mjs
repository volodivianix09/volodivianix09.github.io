#!/usr/bin/env node
// Automated quality audit for example sentences (scales to 20k+ words).
//
// Every example is checked against its card:
//   1. lexical  - a stem of the card translation (ru / altRu) is present in exampleRu.
//                 Catches idioms: "red herring" -> "отвлекающий манёвр" for herring = сельдь.
//                 A lexical miss can also be a harmless paraphrase ("деньги" / "денег"),
//                 so it is treated as a warning unless --strict.
//   2. pos      - the headword occurrence in exampleEn is tagged with a compatible POS
//                 (noun / verb / adjective / adverb) by compromise.
//                 Catches "to clean my room" for clean = чистый (adj) or "a close eye" for close (verb).
//                 POS mismatch is critical: such an example teaches the wrong thing.
//
// Usage:
//   node scripts/qa-examples.mjs            # audit; exit 1 on critical POS mismatches
//   node scripts/qa-examples.mjs --strict   # exit 1 on any mismatch (incl. lexical)
//   node scripts/qa-examples.mjs --list     # print flagged entries (first 80)
//   node scripts/qa-examples.mjs --fix      # auto-heal: re-pick literal Tatoeba example for
//                                           # lexical misses and replace/drop POS mismatches
// --fix needs Tatoeba pair file .tmp-data/anki-rus/rus.txt (same corpus as mining).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import nlp from 'compromise';
import snowball from 'snowball-stemmers';

const TOPICS = ['basics', 'people', 'emotions', 'food', 'travel', 'city', 'home', 'work', 'nature', 'body', 'time', 'tech'];
const CORPUS = '.tmp-data/anki-rus/rus.txt';
const REPORT = '.tmp-data/qa-report.json';
const args = new Set(process.argv.slice(2));
const FIX = args.has('--fix');
const LIST = args.has('--list');
const STRICT = args.has('--strict');

const ruStemmer = snowball.newStemmer('russian');
const ruStems = (text) =>
  String(text || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .split(/[^а-я]+/i)
    .filter((t) => t.length > 1)
    .map((t) => ruStemmer.stem(t));

const latin = (s) => s.toLowerCase().replace(/[^a-z']/g, '');

function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

// Stems match if equal, one is a prefix of the other (word formation),
// or they differ by one letter (беглые гласные: деньги -> денег).
function stemMatch(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length < 4) return false;
  if (long.startsWith(short)) return true;
  if (short.length >= 4 && editDistance(a, b) <= 1) return true;
  return false;
}

function translationMatches(exampleRu, word) {
  const ex = ruStems(exampleRu);
  const targets = [word.ru, ...(word.altRu || [])].flatMap(ruStems);
  return ex.some((e) => targets.some((t) => stemMatch(e, t)));
}

const POS_TAGS = {
  noun: ['Noun'],
  verb: ['Verb'],
  adjective: ['Adjective', 'Value'],
  adverb: ['Adverb'],
};

// Returns 'ok' | 'mismatch' | 'none' (headword not found).
function posMatches(exampleEn, word) {
  const allowed = POS_TAGS[word.pos];
  if (!allowed) return 'ok'; // phrase, pronoun, preposition, ... are not checked here
  const head = latin(word.en);
  if (!head) return 'ok';
  const sentences = nlp(exampleEn).json();
  let found = false;
  let compatible = false;
  let ambiguous = false;
  for (const sentence of sentences) {
    const terms = sentence.terms || [];
    for (let i = 0; i < terms.length; i++) {
      const tok = latin(terms[i].text);
      if (!tok) continue;
      let hit = tok === head;
      // simple inflections: plural / -ed / -ing / -y -> -ies
      if (!hit && head.length >= 4) {
        const stem = head.endsWith('e') || head.endsWith('y') ? head.slice(0, -1) : head;
        if (tok.startsWith(stem) && tok.length - stem.length <= 4) hit = true;
      }
      if (!hit) continue;
      found = true;
      const tags = new Set(terms[i].tags || []);
      if (allowed.some((t) => tags.has(t))) compatible = true;
      // compromise sometimes tags nouns in noun phrases as Verb/Adverb/Value:
      // "into detail", "a light", "half the night" -> do not flag such cases
      if (!compatible && word.pos === 'noun') {
        const prevTags = new Set(terms[i - 1]?.tags || []);
        if (['Determiner', 'Possessive', 'Adjective', 'Preposition'].some((t) => prevTags.has(t))) ambiguous = true;
      }
    }
  }
  if (!found) return 'none';
  if (compatible || ambiguous) return 'ok';
  return 'mismatch';
}

function audit(word) {
  if (!word.exampleEn || !word.exampleRu) return null;
  const issues = [];
  if (!translationMatches(word.exampleRu, word)) issues.push('lexical');
  if (posMatches(word.exampleEn, word) === 'mismatch') issues.push('pos');
  return issues.length ? issues : null;
}

// ---------- load ----------
const topicsData = new Map();
const words = [];
for (const topic of TOPICS) {
  const arr = JSON.parse(readFileSync(`src/data/topics/${topic}.json`, 'utf8'));
  topicsData.set(topic, arr);
  words.push(...arr);
}

// ---------- audit ----------
const flagged = [];
for (const w of words) {
  const issues = audit(w);
  if (issues) flagged.push({ id: w.id, en: w.en, ru: w.ru, pos: w.pos, exampleEn: w.exampleEn, exampleRu: w.exampleRu, issues });
}
const withExample = words.filter((w) => w.exampleEn).length;
const byIssue = {};
for (const f of flagged) for (const i of f.issues) byIssue[i] = (byIssue[i] || 0) + 1;
console.log(`QA examples: checked ${withExample}, flagged ${flagged.length} (${JSON.stringify(byIssue)})`);
if (LIST) {
  for (const f of flagged.slice(0, 80)) console.log(`- [${f.issues.join('+')}] ${f.id} ${f.en} = ${f.ru} :: ${f.exampleEn} :: ${f.exampleRu}`);
}

if (!FIX) {
  writeFileSync(REPORT, JSON.stringify({ at: new Date().toISOString(), checked: withExample, flagged }, null, 1), 'utf8');
  const critical = flagged.filter((f) => f.issues.includes('pos')).length;
  console.log(`critical (part of speech): ${critical}, warnings (lexical paraphrase): ${byIssue.lexical || 0}`);
  process.exitCode = critical || (STRICT && flagged.length) ? 1 : 0;
} else {
  // ---------- auto-fix ----------
  if (!existsSync(CORPUS)) {
    console.error('Corpus not found:', CORPUS, '- cannot re-mine examples');
    process.exit(2);
  }
  const usedEn = new Set(words.map((w) => (w.exampleEn || '').toLowerCase()).filter(Boolean));
  const cyrOk = /^[А-Яа-яЁё ,.!?;:—–<>"()'-]+$/;
  const latOk = /^[A-Za-z0-9 ,.!?;:'"()\-]+$/;
  const properName = /\b(Tom|Mary|Bob|John|Alice|Jack|Jane|Mike|Ken|Yumi|Boston|Japan|Tokyo|America|London)\b/;

  function score(en, ru, exact) {
    const n = en.split(/\s+/).length;
    if (n < 4 || n > 11) return -1;
    if (en.length > 90 || ru.length > 112) return -1;
    if (!/[.!?:]$/.test(en) || !/[.!?:]$/.test(ru)) return -1;
    if (!cyrOk.test(ru) || !latOk.test(en)) return -1;
    if (/[0-9]/.test(en) || /[0-9]/.test(ru)) return -1;
    let s = 100 - Math.abs(n - 6.5) * 3;
    if (exact) s += 6;
    if (properName.test(en)) s -= 24;
    if (/[?!]/.test(en)) s -= 4;
    if (/[,;:]/.test(en)) s -= 1.5;
    if (en.length < 28) s += 3;
    return s;
  }

  // index wanted headwords by first word for fast corpus scan
  const byFirst = new Map();
  for (const f of flagged) {
    const w = words.find((x) => x.id === f.id);
    const key = w.en.toLowerCase();
    const first = key.replace(/^[^a-z']+/, '').split(/\s+/)[0].replace(/[^a-z'-]/g, '');
    if (!first) continue;
    if (!byFirst.has(first)) byFirst.set(first, []);
    byFirst.get(first).push({ key, word: w });
  }

  const best = new Map();
  const lines = readFileSync(CORPUS, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const i1 = line.indexOf('\t');
    if (i1 < 0) continue;
    const i2 = line.indexOf('\t', i1 + 1);
    if (i2 < 0) continue;
    const en = line.slice(0, i1).trim();
    const ru = line.slice(i1 + 1, i2).trim();
    if (!en || !ru) continue;
    const lowerEn = en.toLowerCase();
    if (usedEn.has(lowerEn)) continue;
    const tokens = lowerEn.replace(/^[^a-z']+|[^a-z']+$/g, '').split(/\s+/);
    for (let ti = 0; ti < tokens.length; ti++) {
      const cands = byFirst.get(tokens[ti]);
      if (!cands) continue;
      for (const { key, word } of cands) {
        if (cands.length > 1 && !lowerEn.includes(key)) continue;
        // word-boundary check for the full key
        const p = lowerEn.indexOf(key);
        if (p < 0) continue;
        const before = p === 0 ? '' : lowerEn[p - 1];
        const after = lowerEn[p + key.length] || '';
        if (before && /[a-z]/.test(before)) continue;
        if (after && /[a-z]/.test(after) && (key.length <= 3 || key.includes(' '))) continue;
        if (!translationMatches(ru, word)) continue;
        if (posMatches(en, word) === 'mismatch') continue;
        const sc = score(en, ru, !after || !/[a-z']/.test(after));
        if (sc < 0) continue;
        const prev = best.get(key);
        if (!prev || sc > prev.score) best.set(key, { score: sc, en, ru });
      }
    }
  }

  let replaced = 0;
  let dropped = 0;
  let repairedLexical = 0;
  let keptParaphrase = 0;
  for (const f of flagged) {
    const w = words.find((x) => x.id === f.id);
    const key = w.en.toLowerCase();
    const cand = best.get(key);
    const hasPosIssue = f.issues.includes('pos') || f.pos === 'phrase';
    if (cand) {
      w.exampleEn = cand.en;
      w.exampleRu = cand.ru;
      usedEn.add(cand.en.toLowerCase());
      replaced++;
      if (!hasPosIssue) repairedLexical++;
    } else if (hasPosIssue) {
      // no clean literal example -> it is safer to show no example than a misleading one
      // (POS mismatch, or a phrase whose example could belong to another sense)
      delete w.exampleEn;
      delete w.exampleRu;
      dropped++;
    } else {
      keptParaphrase++;
    }
  }

  for (const topic of TOPICS) {
    const arr = topicsData.get(topic);
    writeFileSync(`src/data/topics/${topic}.json`, '[\n' + arr.map((w) => JSON.stringify(w)).join(',\n') + '\n]\n', 'utf8');
  }

  // re-audit
  const reFlagged = words.map(audit).filter(Boolean);
  const remainingPos = reFlagged.filter((i) => i.includes('pos')).length;
  const remainingLex = reFlagged.filter((i) => i.includes('lexical')).length;
  const finalWithExample = words.filter((w) => w.exampleEn).length;
  console.log(`QA fix: replaced ${replaced} (lexical-only repaired: ${repairedLexical}), dropped ${dropped} (POS mismatch without clean candidate), kept paraphrase ${keptParaphrase}`);
  console.log(`after fix: examples ${finalWithExample}/${words.length}, remaining POS issues ${remainingPos}, lexical warnings ${remainingLex}`);
  writeFileSync(REPORT, JSON.stringify({ at: new Date().toISOString(), fixed: true, replaced, dropped, repairedLexical, keptParaphrase, remainingPos, remainingLex }, null, 1), 'utf8');
  if (remainingPos) process.exitCode = 1;
}
