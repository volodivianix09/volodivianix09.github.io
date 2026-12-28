# Lexi — слова, которые остаются

Свайп-тренажёр английских слов в формате карточек: вправо — **знаю**, влево — **ещё не знаю**, тап — переворот с переводом, примером и подсказкой. Работает как PWA и полностью офлайн, прогресс хранится в браузере.

- 480 слов и выражений, 12 тем, уровни A1–C1, IPA, примеры с переводом, 149 подсказок.
- Два направления: **EN → RU** и **RU → EN**.
- Интервальное повторение (облегчённый SM-2), дневная цель, серия дней, XP, статистика по темам.
- Свайпы пальцем/мышью, кнопки и клавиатура, отмена последнего свайпа, возврат забытых слов в том же подходе.
- Светлая и тёмная темы, онбординг, экспорт/импорт прогресса, установка как приложение.

Концепция: [CONCEPT.md](./CONCEPT.md).

## Быстрый старт

```powershell
npm install
npm run dev        # http://127.0.0.1:5173
```

Сборка и предпросмотр production-версии (с service worker):

```powershell
npm run build
npm run preview    # http://127.0.0.1:4173
```

## Скрипты

| Команда | Что делает |
|---|---|
| `npm run dev` | Dev-сервер Vite |
| `npm run build` | Проверка типов + production-сборка в `dist/` |
| `npm run preview` | Локальный сервер собранной версии |
| `npm run typecheck` | `tsc -b` без сборки |
| `npm test` | Юнит-тесты логики (Vitest, 110 тестов) |
| `npm run test:e2e` | E2E-сценарии в Chromium (Playwright, 17 сценариев: свайпы, жесты, клавиатура, итоги, словарь, настройки, PWA-офлайн после первого визита, отмена в полёте, короткие экраны 320×568–375×667, доступность по axe-core) |
| `npm run verify:data` | Валидация базы слов (`src/data/words.json`) |
| `npm run icons` | Перегенерация PNG-иконок PWA из векторного макета |

Для E2E нужен установленный Chromium из Playwright (`npx playwright install chromium`); скрипт сам находит его в `%LOCALAPPDATA%\ms-playwright`. Перед `test:e2e` нужна свежая сборка (`npm run build`). Скриншоты для визуальной проверки: `node e2e/shot.mjs http://127.0.0.1:4173` (складываются в `.shots/`).

## Структура

```
src/
  data/         words.json (480 слов), topics.ts (12 тем, тона, подписи частей речи), index.ts
  lib/          srs.ts, deck.ts, stats.ts, storage.ts, speech.ts, text.ts + *.test.ts
  hooks/        useStudySession.ts (конечный автомат подхода), useTheme.ts, useInstallPrompt.ts
  components/   SwipeCard.tsx (drag/свайп/3D-флип), Icons.tsx, Brand.tsx, ProgressRing.tsx
  screens/      StudyHub, SessionView, SummaryView, DictionaryScreen, ProgressScreen,
                SettingsScreen, Onboarding, StudyScreen
  styles/       fonts.css (локальные @font-face), tokens.css, base.css, card.css, shell.css, screens.css
  assets/fonts/ 4 сабсета woff2 (Onest кириллица/латиница/latin-ext, Fraunces латиница) + лицензии OFL
public/         manifest.webmanifest, sw.js (шаблон с плейсхолдерами), favicon.svg, icons/
scripts/        verify-data.mjs, make-icons.mjs
e2e/            run.mjs (сценарии), shot.mjs (скриншоты)
vite.config.ts  сборка + плагин, подставляющий в sw.js precache-список и версию кэша
```

## Как устроено повторение

- Новая карточка: `reps = 0, ease = 2.5`.
- Свайп **«Знаю»**: интервалы 1 → 3 → 7 дней, затем `round(предыдущий × ease)` (≈ 19, 52, 143 дня…), `ease +0.05` (максимум 2.8). После четвёртого успеха карточка становится **освоенной** (+15 XP бонусом).
- Свайп **«Повторю»**: карточка возвращается в этом же подходе через 3 другие карточки, `ease −0.2` (минимум 1.3), `reps = 0`, фаза «в обучении».
- Подход собирается из просроченных повторений, затем новых слов, затем ближайших будущих повторений (режим «Умный»); есть режимы «Новые» и «Повторение».
- Серия дней растёт, пока есть хотя бы один свайп в день; в итогах «трудными» считаются слова, которые хотя бы раз свайпнули влево, — их можно повторить отдельным подходом.

## Клавиатура

| Клавиша | Действие |
|---|---|
| `→` | Знаю |
| `←` | Повторить |
| `Пробел` / `Enter` | Перевернуть карточку |
| `Z` (или `Я`) | Вернуть последнюю карточку |
| `Esc` | Выйти из подхода |

## Формат слова

```json
{
  "id": "advice",
  "en": "advice",
  "ru": "совет",
  "altRu": ["рекомендация"],
  "pos": "noun",
  "level": "B1",
  "topic": "people",
  "ipa": "ədˈvaɪs",
  "exampleEn": "My grandfather gave me some useful advice.",
  "exampleRu": "Дедушка дал мне несколько полезных советов.",
  "hint": "Неисчисляемое: «совет» как рекомендация не имеет множественного числа."
}
```

Инварианты проверяет `npm run verify:data`: 480 слов, по 40 на тему, допустимые уровни/части речи/темы, IPA без слэшей, примеры с пунктуацией, кириллица в русских полях и латиница в английских.

## PWA и офлайн

- `public/manifest.webmanifest`: standalone, иконки 192/512 и maskable 512, тема `#0D1020`.
- `public/sw.js` — шаблон; при `npm run build` плагин из `vite.config.ts` подставляет в `dist/sw.js` реальный precache-список (оболочка, иконки, хешированные JS/CSS и шрифты) и имя кэша `lexi-<хеш>`.
- При установке SW сразу кладёт всё в precache и забирает страницу под управление (`clients.claim()`), поэтому офлайн работает уже после первого визита. Навигация — network-first с фолбэком на `/index.html` (кэшируются только успешные ответы); `/assets/*` — cache-first; манифест/иконки/favicon — stale-while-revalidate. При новом релизе хеш меняется, старый кэш удаляется в `activate` — вручную версию поднимать не нужно.
- В dev-режиме service worker не регистрируется; проверяйте офлайн через `npm run build && npm run preview`.
- Установка: кнопка в «Настройках» (через `beforeinstallprompt`) или меню браузера / «Поделиться → На экран „Домой“» на iOS.

## Стек

Vite 8, React 19, TypeScript (strict), рукописный CSS с токенами и `oklch`, без UI- и анимационных библиотек. Шрифты — только нужные вариативные сабсеты локально в `src/assets/fonts` (Fraunces + Onest, OFL): 4 файла ≈ 117 КБ, IPA-символы, которых нет в этих сабсетах, браузер берёт из системного шрифта. Production-бандл: JS ≈ 134 КБ gzip (включая базу из 480 слов), CSS ≈ 11 КБ gzip. В devDependencies для тестов — `vitest`, `playwright-core`, `axe-core`.
