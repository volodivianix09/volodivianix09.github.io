#!/usr/bin/env node
// Обогащение базы словоформами для умного поиска: node scripts/enrich-forms.mjs
// Читает src/data/topics/*.json, добавляет необязательное поле forms (в конец объекта)
// для однословных существительных, глаголов, прилагательных и наречий.
// Скрипт идемпотентный: формы пересчитываются детерминированно, файлы перезаписываются
// только если что-то изменилось; остальные поля и порядок ключей не трогаются.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import nlp from 'compromise';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const TOPICS = ['basics', 'people', 'emotions', 'food', 'travel', 'city', 'home', 'work', 'nature', 'body', 'time', 'tech'];
const ELIGIBLE_POS = new Set(['noun', 'verb', 'adjective', 'adverb']);
const FORM_RE = /^[a-z][a-z'-]*$/;
const MAX_FORMS = 8;

// ---------- ручные правки ----------
// Существительные: компромисс не образует множественное число или ошибается.
const NOUN_OVERRIDES = {
  bill: ['bills'],
  visa: ['visas'],
  phobia: ['phobias'],
  gale: ['gales'],
  footbridge: ['footbridges'],
  turkey: ['turkeys'],
  stew: ['stews'],
  currency: ['currencies'],
  jellyfish: ['jellyfishes'],
  schoolchild: ['schoolchildren'],
  'passer-by': ['passers-by'],
  'self-control': ['self-controls'],
  'self-esteem': ['self-esteems'],
  'off-season': ['off-seasons'],
  'check-up': ['check-ups'],
  'run-up': ['run-ups'],
};

// Неисчисляемые / абстрактные / собирательные существительные — множественное число не нужно.
const NOUN_NO_PLURAL = new Set([
  // basics
  'attention', 'progress', 'coherence', 'competence', 'reliability', 'essence', 'evidence', 'intent', 'consensus', 'rationale',
  // people
  'childhood', 'adulthood', 'encouragement', 'faithfulness', 'sincerity', 'kindness', 'courage', 'upbringing', 'parenthood',
  'adolescence', 'mentoring', 'companionship', 'offspring', 'camaraderie', 'compassion', 'integrity', 'humility', 'modesty',
  'arrogance', 'selfishness', 'generosity', 'candour', 'etiquette', 'rudeness', 'heritage', 'lineage', 'cooperation', 'altruism',
  'charisma', 'demeanour', 'kinship', 'rapport', 'solidarity', 'estrangement', 'conformity', 'ostracism', 'nepotism', 'chivalry',
  'bigotry', 'snobbery', 'togetherness',
  // emotions
  'fun', 'anger', 'care', 'relief', 'pride', 'shame', 'guilt', 'gratitude', 'admiration', 'boredom', 'hatred', 'confidence',
  'determination', 'enthusiasm', 'humour', 'grief', 'envy', 'amazement', 'awkwardness', 'fright', 'bitterness', 'disgust',
  'fondness', 'infatuation', 'tenderness', 'despair', 'isolation', 'satisfaction', 'optimism', 'pessimism', 'dignity', 'conscience',
  'willpower', 'anticipation', 'appreciation', 'exhaustion', 'empathy', 'bliss', 'glee', 'exhilaration', 'awe', 'adoration',
  'reverence', 'liking', 'sentimentality', 'anguish', 'dismay', 'dejection', 'despondency', 'hopelessness', 'helplessness',
  'numbness', 'emptiness', 'elation', 'abandonment', 'alienation', 'contempt', 'disdain', 'wrath', 'indignation', 'loathing',
  'antipathy', 'bewilderment', 'perplexity', 'astonishment', 'dread', 'composure', 'contentment', 'serenity', 'tranquility',
  'lightheartedness', 'morale', 'tranquillity', 'rancour', 'solitude', 'playfulness', 'cheerfulness', 'loneliness', 'nervousness',
  'calmness', 'shyness',
  // food
  'garlic', 'broccoli', 'corn', 'spinach', 'celery', 'ginger', 'asparagus', 'porridge', 'popcorn', 'wheat', 'buckwheat', 'milk',
  'custard', 'beef', 'bacon', 'ham', 'seafood', 'caviar', 'cod', 'venison', 'ketchup', 'mustard', 'mayonnaise', 'cinnamon',
  'vanilla', 'basil', 'parsley', 'dill', 'saffron', 'lemonade', 'spaghetti', 'digestion', 'cholesterol',
  // travel / city
  'sightseeing', 'turbulence', 'immigration', 'insurance', 'graffiti', 'urbanisation', 'gentrification', 'homelessness', 'vandalism',
  'smog', 'speeding', 'congestion', 'gridlock', 'navigation', 'parking', 'architecture', 'scaffolding', 'nightlife',
  // home
  'decor', 'sandpaper', 'bleach', 'cleaning', 'dirt', 'mould', 'clutter', 'rubbish', 'heating', 'limescale', 'upholstery',
  'condensation', 'housewarming',
  // work
  'staff', 'management', 'leadership', 'employment', 'unemployment', 'probation', 'overtime', 'marketing', 'plagiarism', 'coursework',
  'tuition',
  // nature
  'gravel', 'weather', 'water', 'sleet', 'daylight', 'pollution', 'recycling', 'humidity', 'conservation', 'vegetation',
  'biodiversity', 'deforestation', 'mud', 'smoke', 'fauna', 'nature',
  // body
  'health', 'flu', 'nausea', 'dizziness', 'obesity', 'nutrition', 'metabolism', 'vitality', 'hygiene', 'fitness', 'asthma',
  'swimming', 'running', 'cycling', 'jogging', 'flexibility',
  // time
  'punctuality', 'waiting', 'eternity', 'regularity', 'urgency', 'procrastination', 'timekeeping', 'longevity', 'cessation',
  'inception', 'transience', 'modernity', 'posterity', 'tardiness', 'permanence', 'noon', 'midnight', 'dusk', 'midday', 'daytime',
  'prehistory',
  // tech
  'firmware', 'software', 'spyware', 'hardware', 'malware', 'data', 'coverage', 'privacy', 'cybersecurity', 'cooling', 'hosting',
  'footage', 'roaming', 'authentication', 'spam', 'clickbait',
  // прочее
  'police', 'cattle',
]);

// Правильные множественные числа, которые не выводятся простыми правилами.
const IRREG_PLURALS = new Set([
  'halves', 'lives', 'leaves', 'loaves', 'knives', 'wives', 'wolves', 'shelves', 'bookshelves',
  'children', 'schoolchildren', 'men', 'women', 'people', 'gentlemen', 'mice', 'geese', 'teeth', 'feet', 'oxen',
  'criteria', 'phenomena', 'emphases', 'analyses', 'diagnoses', 'theses', 'oases', 'crises', 'bases', 'matrices', 'indices',
  'curricula', 'media', 'data', 'bacteria', 'cacti', 'octopi', 'stadia', 'millennia', 'formulae', 'antennae', 'larvae',
  'passers-by', 'check-ups', 'run-ups', 'self-controls', 'self-esteems', 'off-seasons',
]);

// Глаголы: исправления ошибок compromise и дополнения.
const VERB_OVERRIDES = {
  be: ['am', 'are', 'is', 'was', 'were', 'been', 'being'],
  fawn: ['fawned', 'fawns', 'fawning'],
  bore: ['bored', 'bores', 'boring'],
  soothe: ['soothed', 'soothes', 'soothing'],
  seethe: ['seethed', 'seethes', 'seething'],
  shred: ['shredded', 'shreds', 'shredding'],
  distil: ['distilled', 'distils', 'distilling'],
  thicken: ['thickened', 'thickens', 'thickening'],
  sightsee: ['sightsees', 'sightseeing'],
  row: ['rowed', 'rows', 'rowing'],
  soften: ['softened', 'softens', 'softening'],
  sneeze: ['sneezed', 'sneezes', 'sneezing'],
  wheeze: ['wheezed', 'wheezes', 'wheezing'],
  tick: ['ticked', 'ticks', 'ticking'],
  paste: ['pasted', 'pastes', 'pasting'],
  plateau: ['plateaus', 'plateaued', 'plateauing'],
  embed: ['embedded', 'embeds', 'embedding'],
  intercept: ['intercepts', 'intercepted', 'intercepting'],
  dive: ['dived', 'dove', 'dives', 'diving'],
  flow: ['flowed', 'flowing', 'flows'],
};

// Нерегулярные формы прошедшего времени, которым доверяем (проверено вручную).
const IRREG_PAST = new Set([
  'was', 'had', 'did', 'made', 'took', 'got', 'gave', 'put', 'came', 'went', 'saw', 'knew', 'said', 'read', 'wrote', 'told',
  'spoke', 'built', 'sat', 'stood', 'ran', 'slept', 'bought', 'found', 'thought', 'understood', 'chose', 'brought', 'kept',
  'held', 'forgot', 'became', 'left', 'paid', 'fell', 'strove', 'met', 'forgave', 'babysat', 'misunderstood', 'froze', 'bit',
  'fed', 'ground', 'flew', 'withdrew', 'caught', 'dove', 'overtook', 'drove', 'oversaw', 'rebuilt', 'strode', 'swept', 'wove',
  'hung', 'wrung', 'shrank', 'taught', 'quit', 'led', 'retook', 'undertook', 'grew', 'blew', 'shone', 'rose', 'outgrew',
  'overgrew', 'stung', 'bled', 'unwound', 'bent', 'overcame', 'beat', 'spread', 'swam', 'foresaw', 'overslept', 'rewound',
  'forecast', 'sent', 'troubleshot', 'undid', 'reset', 'broadcast', 'overwrote', 'sublet', 'hurt',
]);

// Нерегулярные причастия прошедшего времени (отличаются от PastTense), которым доверяем.
const IRREG_PARTICIPLE = new Set([
  'been', 'done', 'gone', 'taken', 'gotten', 'given', 'come', 'seen', 'known', 'written', 'spoken', 'run', 'chosen', 'shown',
  'forgotten', 'become', 'fallen', 'striven', 'forgiven', 'borne', 'frozen', 'bitten', 'flown', 'withdrawn', 'overtaken',
  'driven', 'overseen', 'stridden', 'woven', 'sewn', 'spilt', 'shrunk', 'retaken', 'undertaken', 'grown', 'blown', 'risen',
  'sown', 'outgrown', 'overgrown', 'overcome', 'beaten', 'swum', 'foreseen', 'undone', 'overwritten',
]);

// Прилагательные: нерегулярные степени сравнения.
const ADJ_OVERRIDES = {
  good: ['better', 'best'],
  bad: ['worse', 'worst'],
  far: ['farther', 'farthest', 'further', 'furthest'],
  little: ['less', 'least', 'littler', 'littlest'],
  much: ['more', 'most'],
  many: ['more', 'most'],
  old: ['older', 'oldest', 'elder', 'eldest'],
  ill: ['worse', 'worst'],
  mushy: ['mushier', 'mushiest'],
};

// Прилагательные без степеней сравнения (абсолютные, относительные, местоименные и т.п.).
const ADJ_NO_COMPARE = new Set([
  'same', 'own', 'main', 'next', 'last', 'first', 'second', 'whole', 'half', 'dead', 'alive', 'real', 'right', 'wrong', 'other',
  'final', 'general', 'local', 'national', 'public', 'private', 'social', 'foreign', 'possible', 'impossible', 'necessary',
  'favourite', 'favorite', 'different', 'ancient', 'modern', 'sudden', 'wooden', 'golden', 'triangular', 'russian', 'english',
  'only', 'former', 'latter', 'elder', 'inner', 'outer', 'upper', 'sheer', 'mere', 'utter', 'chief', 'key', 'top', 'bottom',
  'front', 'back', 'left', 'daily', 'weekly', 'monthly', 'yearly', 'nightly', 'hourly', 'fake', 'numb', 'stuck', 'charter',
  'viable', 'loyal', 'burnt', 'worn', 'prompt', 'blind', 'paid', 'brick', 'fluent', 'limber',
]);

// Двусложные прилагательные, которые всё же образуют степени с -er/-est.
const ADJ_TWO_SYLLABLE = new Set([
  'quiet', 'polite', 'cruel', 'clever', 'bitter', 'tender', 'sober', 'slender', 'humble', 'noble', 'gentle', 'simple', 'able',
  'subtle', 'narrow', 'shallow', 'yellow', 'mellow',
]);

// Наречия: степени сравнения только для общеупотребительных исключений.
const ADV_OVERRIDES = {
  well: ['better', 'best'],
  badly: ['worse', 'worst'],
  soon: ['sooner', 'soonest'],
};

// ---------- вспомогательные функции ----------
const clean = (s) => String(s || '').trim().toLowerCase();

function finalize(base, candidates) {
  const out = new Set();
  for (const raw of candidates) {
    const f = clean(raw);
    if (!FORM_RE.test(f) || f.length < 2) continue;
    if (f === base || f === `${base}'s` || f === `${base}'`) continue;
    out.add(f);
  }
  return [...out].sort().slice(0, MAX_FORMS);
}

// --- глаголы ---
const regPast = (b) => (/[^aeiou]y$/.test(b) ? [b.slice(0, -1) + 'ied'] : /e$/.test(b) ? [b + 'd'] : [b + 'ed', b + b.slice(-1) + 'ed']);
const regS = (b) =>
  /[^aeiou]y$/.test(b) ? [b.slice(0, -1) + 'ies'] : /(s|x|z|ch|sh|o)$/.test(b) ? [b + 'es'] : [b + 's'];
const regIng = (b) => {
  const out = [b + 'ing', b + b.slice(-1) + 'ing'];
  if (/e$/.test(b) && !/ee$/.test(b)) out.push(b.slice(0, -1) + 'ing');
  if (/ie$/.test(b)) out.push(b.slice(0, -2) + 'ying');
  return out;
};
const fallbackPast = (b) => (/[^aeiou]y$/.test(b) ? b.slice(0, -1) + 'ied' : /e$/.test(b) ? b + 'd' : b + 'ed');
const fallbackS = (b) => regS(b)[0];
const fallbackIng = (b) => (/ie$/.test(b) ? b.slice(0, -2) + 'ying' : /e$/.test(b) && !/ee$/.test(b) ? b.slice(0, -1) + 'ing' : b + 'ing');

function verbForms(base) {
  if (VERB_OVERRIDES[base]) return VERB_OVERRIDES[base];
  let conj = [];
  try {
    conj = nlp(base).verbs().conjugate();
  } catch {}
  if (!Array.isArray(conj) || !conj.length) {
    try {
      conj = nlp(base).tag('Verb').verbs().conjugate();
    } catch {}
  }
  const x = (Array.isArray(conj) && conj[0]) || {};
  const past = clean(x.PastTense);
  const part = clean(x.Participle);
  const p3 = clean(x.PresentTense);
  const ger = clean(x.Gerund);
  const out = [];
  if (past && (regPast(base).includes(past) || IRREG_PAST.has(past))) out.push(past);
  else out.push(fallbackPast(base));
  if (part && part !== past && IRREG_PARTICIPLE.has(part)) out.push(part);
  if (p3 && (regS(base).includes(p3) || p3 === 'has' || p3 === 'is' || p3 === 'does')) out.push(p3);
  else out.push(fallbackS(base));
  if (ger && regIng(base).includes(ger)) out.push(ger);
  else out.push(fallbackIng(base));
  return out;
}

// --- существительные ---
function nounForms(base) {
  if (NOUN_NO_PLURAL.has(base)) return [];
  if (NOUN_OVERRIDES[base]) return NOUN_OVERRIDES[base];
  let p = '';
  try {
    p = nlp(base).tag('Noun').nouns().toPlural().out('text');
  } catch {}
  p = clean(p);
  if (!p || p === base) return [];
  const regular = p === `${base}s` || p === `${base}es` || (/[^aeiou]y$/.test(base) && p === base.slice(0, -1) + 'ies');
  return regular || IRREG_PLURALS.has(p) ? [p] : [];
}

// --- прилагательные ---
function syllables(word) {
  const s = word.toLowerCase().replace(/[^a-z]/g, '').replace(/qu/g, 'q').replace(/y(?=[aeiou])/g, 'j').replace(/([aeiou])y(?![aeiou])/g, '$1');
  if (!s) return 0;
  let n = (s.match(/[aeiouy]+/g) || []).length;
  if (n > 1 && /e$/.test(s) && !/[^aeiou]le$/.test(s)) n -= 1;
  return Math.max(1, n);
}

function adjAllowsRegular(base) {
  if (base.includes('-')) return false;
  if (ADJ_NO_COMPARE.has(base)) return false;
  if (base.length > 3 && /ed$/.test(base)) return false; // причастия: bored, packed, worried
  if (/ing$/.test(base)) return false; // boring, exciting
  if (/en$/.test(base)) return false; // wooden, golden
  const n = syllables(base);
  if (n === 1) return true;
  if (n === 2) {
    if (ADJ_TWO_SYLLABLE.has(base)) return true;
    if (/[^aeiou]y$/.test(base) || /[aeiou]y$/.test(base)) return true; // happy, grey
    if (/[^aeiou]le$/.test(base)) return true; // simple, gentle
    if (/ow$/.test(base)) return true; // narrow, yellow
    if (/[^aeiou]er$/.test(base)) return true; // clever, tender
  }
  return false;
}

function adjFormValid(base, form, suffix) {
  if (!form || form === base) return false;
  if (/[^aeiou]y$/.test(base)) {
    const iForm = base.slice(0, -1) + (suffix === 'er' ? 'ier' : 'iest');
    if (form === iForm) return true;
    return syllables(base) === 1 && form === base + suffix; // shy -> shyer
  }
  return form === base + suffix || form === base.slice(0, -1) + suffix || form === base + base.slice(-1) + suffix;
}

function adjForms(base) {
  if (ADJ_OVERRIDES[base]) return ADJ_OVERRIDES[base];
  if (!adjAllowsRegular(base)) return [];
  let comp = '';
  let sup = '';
  try {
    comp = nlp(base).tag('Adjective').adjectives().toComparative().out('text');
    sup = nlp(base).tag('Adjective').adjectives().toSuperlative().out('text');
  } catch {}
  const out = [];
  if (adjFormValid(base, clean(comp), 'er')) out.push(clean(comp));
  if (adjFormValid(base, clean(sup), 'est')) out.push(clean(sup));
  return out;
}

// ---------- генерация ----------
function formsFor(word) {
  if (!ELIGIBLE_POS.has(word.pos)) return [];
  const base = clean(word.en);
  if (!FORM_RE.test(base)) return [];
  switch (word.pos) {
    case 'verb':
      return finalize(base, verbForms(base));
    case 'noun':
      return finalize(base, nounForms(base));
    case 'adjective':
      return finalize(base, adjForms(base));
    case 'adverb':
      return finalize(base, ADV_OVERRIDES[base] || []);
    default:
      return [];
  }
}

const examplesWanted = ['go', 'child', 'study', 'good', 'big'];
const exampleForms = {};
let totalWithForms = 0;
let totalForms = 0;
let totalWords = 0;
const withFormsByPos = {};
const changedFiles = [];

for (const topic of TOPICS) {
  const file = join(root, 'src', 'data', 'topics', `${topic}.json`);
  const raw = readFileSync(file, 'utf8');
  const arr = JSON.parse(raw);
  if (!Array.isArray(arr)) throw new Error(`${topic}: ожидался массив`);
  let changed = false;
  const next = arr.map((word) => {
    totalWords += 1;
    const forms = formsFor(word);
    const hadForms = Object.prototype.hasOwnProperty.call(word, 'forms');
    const same = hadForms && Array.isArray(word.forms) && word.forms.length === forms.length && word.forms.every((f, i) => f === forms[i]);
    if (same) {
      if (forms.length) {
        totalWithForms += 1;
        totalForms += forms.length;
        withFormsByPos[word.pos] = (withFormsByPos[word.pos] || 0) + 1;
        if (examplesWanted.includes(clean(word.en))) exampleForms[clean(word.en)] = forms;
      }
      return word;
    }
    changed = true;
    // сохраняем порядок остальных полей, forms добавляем в конец
    const out = {};
    for (const k of Object.keys(word)) {
      if (k === 'forms') continue;
      out[k] = word[k];
    }
    if (forms.length) out.forms = forms;
    if (forms.length) {
      totalWithForms += 1;
      totalForms += forms.length;
      withFormsByPos[word.pos] = (withFormsByPos[word.pos] || 0) + 1;
      if (examplesWanted.includes(clean(word.en))) exampleForms[clean(word.en)] = forms;
    }
    return out;
  });
  if (changed) {
    const content = '[\n' + next.map((w) => JSON.stringify(w)).join(',\n') + '\n]\n';
    if (content !== raw) {
      writeFileSync(file, content, 'utf8');
      changedFiles.push(topic);
    }
  }
}

console.log(`words: ${totalWords}`);
console.log(`words with forms: ${totalWithForms} (${JSON.stringify(withFormsByPos)})`);
console.log(`total forms: ${totalForms}, avg ${(totalForms / Math.max(1, totalWithForms)).toFixed(2)} per word`);
console.log('examples:');
for (const en of examplesWanted) console.log(`  ${en}: ${exampleForms[en] ? exampleForms[en].join(', ') : '(нет форм)'}`);
console.log(changedFiles.length ? `updated topics: ${changedFiles.join(', ')}` : 'no changes (already up to date)');
