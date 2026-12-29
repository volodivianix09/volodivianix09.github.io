import { useCallback, useMemo, useRef, useState, useEffect } from 'react';
import type { CardMode, Direction, ProgressData, SessionConfig, SessionFormat, Settings, TopicId, Word } from './types';
import { WORDS_TOTAL } from './data';
import { overallStats } from './lib/stats';
import { levelForXp } from './lib/level';
import { syncAchievements } from './lib/achievements';
import { createDefaultProgress, exportProgress, importProgress, loadProgress, saveProgress } from './lib/storage';
import { pluralDays } from './lib/text';
import { useStudySession, type ProgressAccess } from './hooks/useStudySession';
import { useTheme } from './hooks/useTheme';
import { useInstallPrompt } from './hooks/useInstallPrompt';
import { Brand } from './components/Brand';
import { ProgressRing } from './components/ProgressRing';
import {
  IconBook,
  IconCards,
  IconChart,
  IconFlame,
  IconInstall,
  IconSettings,
} from './components/Icons';
import { StudyScreen } from './screens/StudyScreen';
import { DictionaryScreen } from './screens/DictionaryScreen';
import { ProgressScreen } from './screens/ProgressScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { Onboarding } from './screens/Onboarding';

type Tab = 'study' | 'dictionary' | 'progress' | 'settings';
type ToastTone = 'info' | 'good' | 'learn';

const TABS: { id: Tab; label: string; Icon: typeof IconCards }[] = [
  { id: 'study', label: 'Учить', Icon: IconCards },
  { id: 'dictionary', label: 'Словарь', Icon: IconBook },
  { id: 'progress', label: 'Прогресс', Icon: IconChart },
  { id: 'settings', label: 'Настройки', Icon: IconSettings },
];

const DEFAULT_CONFIG: SessionConfig = { topic: 'all', level: 'all', size: 20, mode: 'smart' };

/** Вкладка из адреса (используется ярлыками PWA: /?tab=dictionary). */
function tabFromUrl(): Tab {
  try {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t === 'dictionary' || t === 'progress' || t === 'settings' || t === 'study') return t;
  } catch {
    /* без URL */
  }
  return 'study';
}

export default function App() {
  const [progress, setProgressState] = useState<ProgressData>(() => loadProgress());
  const progressRef = useRef(progress);
  const setProgress = useCallback((next: ProgressData) => {
    progressRef.current = next;
    setProgressState(next);
  }, []);
  const access = useMemo<ProgressAccess>(
    () => ({ get: () => progressRef.current, set: setProgress }),
    [setProgress],
  );

  const [tab, setTab] = useState<Tab>(tabFromUrl);
  const [hubConfig, setHubConfig] = useState<SessionConfig>(DEFAULT_CONFIG);
  const [toast, setToast] = useState<{ id: number; text: string; tone: ToastTone } | null>(null);
  const toastTimer = useRef<number | null>(null);
  const toastSeq = useRef(0);

  const study = useStudySession(access);
  const { session, summary, currentWord, start, again, retryHard } = study;
  useTheme(progress.settings.theme);
  const { installAvailable, standalone, install } = useInstallPrompt();

  // Сохраняем прогресс при каждом изменении.
  useEffect(() => {
    saveProgress(progress);
  }, [progress]);

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  const showToast = useCallback((text: string, tone: ToastTone = 'info') => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastSeq.current += 1;
    setToast({ id: toastSeq.current, text, tone });
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const updateSettings = useCallback(
    (patch: Partial<Settings>) => {
      const cur = progressRef.current;
      setProgress({ ...cur, settings: { ...cur.settings, ...patch } });
    },
    [setProgress],
  );

  const handleConfigChange = useCallback((patch: Partial<SessionConfig>) => {
    setHubConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleStart = useCallback(
    (config: SessionConfig, direction: Direction, pool: Word[]): boolean => {
      const ok = start({ ...config, format: progressRef.current.settings.sessionFormat }, direction, pool);
      if (!ok) showToast('Для этой подборки нет слов — измени темы, уровень или режим.', 'learn');
      return ok;
    },
    [showToast, start],
  );

  const handleStartIds = useCallback(
    (ids: string[], config: SessionConfig, direction: Direction, pool: Word[]): boolean => {
      const ok = study.startIds(ids, { ...config, format: progressRef.current.settings.sessionFormat }, direction, pool);
      if (!ok) showToast('Не получилось собрать подборку — попробуй другой набор слов.', 'learn');
      return ok;
    },
    [showToast, study],
  );

  const handleToggleFavorite = useCallback(
    (wordId: string) => {
      const cur = progressRef.current;
      const has = cur.favorites.includes(wordId);
      const favorites = has ? cur.favorites.filter((id) => id !== wordId) : [...cur.favorites, wordId];
      setProgress({ ...cur, favorites });
    },
    [setProgress],
  );

  const handleExport = useCallback(() => {
    try {
      const json = exportProgress(progressRef.current);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const d = new Date();
      const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const a = document.createElement('a');
      a.href = url;
      a.download = `lexi-progress-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 3000);
      showToast('Резервная копия сохранена в файл', 'good');
    } catch {
      showToast('Не удалось сохранить файл. Попробуй ещё раз.', 'learn');
    }
  }, [showToast]);

  const handleImportFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const res = importProgress(text);
        if (!res.ok) {
          showToast(res.error, 'learn');
          return;
        }
        const merged: ProgressData = {
          ...res.progress,
          settings: { ...res.progress.settings, onboardingDone: true },
        };
        study.exit();
        study.dismissSummary();
        setProgress(merged);
        const count = Object.keys(merged.cards).length;
        showToast(`Прогресс загружен: в работе ${count} слов`, 'good');
      } catch {
        showToast('Не удалось прочитать файл.', 'learn');
      }
    },
    [setProgress, showToast, study],
  );

  const handleReset = useCallback(() => {
    const keepSettings = { ...progressRef.current.settings, onboardingDone: true };
    study.exit();
    study.dismissSummary();
    setProgress({ ...createDefaultProgress(), settings: keepSettings });
    showToast('Прогресс сброшен. Начнём с чистого листа!', 'info');
  }, [setProgress, showToast, study]);

  const handleInstall = useCallback(async () => {
    const res = await install();
    if (res === 'accepted') showToast('Lexi установлена — открывай с домашнего экрана', 'good');
    else if (res === 'unavailable') showToast('Установка пока недоступна в этом браузере', 'info');
  }, [install, showToast]);

  const handleOnboarding = useCallback(
    (direction: Direction, dailyGoal: number, topics: TopicId[], cardMode: CardMode, format: SessionFormat) => {
      updateSettings({ direction, dailyGoal, topics, cardMode, sessionFormat: format, onboardingDone: true });
      showToast('Готово! Первый подход ждёт тебя.', 'good');
    },
    [showToast, updateSettings],
  );

  const now = Date.now();
  const overall = useMemo(() => overallStats(progress, now, WORDS_TOTAL), [progress, now]);
  const goalRatio = overall.dailyGoal > 0 ? Math.min(1, overall.todayReviewed / overall.dailyGoal) : 0;
  const immersive = tab === 'study' && (session !== null || summary !== null);
  const levelRef = useRef<number | null>(null);

  // Достижения: синхронизируем после каждого изменения прогресса и показываем новые.
  useEffect(() => {
    const stats = overallStats(progress, Date.now(), WORDS_TOTAL);
    const { progress: next, unlocked } = syncAchievements(progress, stats, Date.now());
    if (unlocked.length > 0) {
      setProgress(next);
      const names = unlocked.map((a) => a.title);
      const text =
        names.length === 1
          ? `Достижение: ${names[0]}`
          : names.length === 2
            ? `Новые достижения: ${names[0]} и ${names[1]}`
            : `Открыто достижений: ${names.length} — первое «${names[0]}»`;
      showToast(text, 'good');
    }
  }, [progress, setProgress, showToast]);

  // Повышение уровня — короткое поздравление, не перекрывающее учёбу.
  useEffect(() => {
    const cur = levelForXp(overall.xp).number;
    if (levelRef.current !== null && cur > levelRef.current) {
      showToast(`Новый уровень: ${levelForXp(overall.xp).title}`, 'good');
    }
    levelRef.current = cur;
  }, [overall.xp, showToast]);

  const showOnboarding = !progress.settings.onboardingDone;

  const selectTab = (next: Tab) => {
    setTab(next);
    window.scrollTo({ top: 0, behavior: 'auto' });
    try {
      const url = new URL(window.location.href);
      if (next === 'study') url.searchParams.delete('tab');
      else url.searchParams.set('tab', next);
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    } catch {
      /* история недоступна — просто переключаем вкладку */
    }
  };

  return (
    <div className={`app${immersive ? ' is-immersive' : ''}`}>
      <a className="skip-link" href="#main">
        К содержанию
      </a>

      <aside className="sidebar" inert={showOnboarding}>
        <Brand />
        <nav className="side-nav" aria-label="Основная навигация">
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className={`side-link${tab === id ? ' is-active' : ''}`}
              aria-current={tab === id ? 'page' : undefined}
              onClick={() => selectTab(id)}
              data-testid={`nav-${id}`}
            >
              <Icon size={20} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="side-spacer" />

        <div className="side-goal card-panel">
          <ProgressRing
            value={goalRatio}
            size={52}
            stroke={6}
            color={overall.goalReached ? 'var(--know)' : 'var(--accent)'}
            ariaLabel={`Цель на сегодня: ${overall.todayReviewed} из ${overall.dailyGoal}`}
          >
            <span className="side-goal-num num">{overall.todayReviewed}</span>
          </ProgressRing>
          <div className="side-goal-text">
            <p className="side-goal-title">{overall.goalReached ? 'Цель выполнена' : 'Цель на сегодня'}</p>
            <p className="side-goal-sub num">
              {overall.todayReviewed} из {overall.dailyGoal} слов за сегодня
            </p>
          </div>
        </div>

        {installAvailable && !standalone && (
          <button type="button" className="side-install" onClick={handleInstall}>
            <IconInstall size={17} />
            Установить приложение
          </button>
        )}

        <div className="side-foot">
          <span className={`side-streak${overall.streak > 0 ? ' is-hot' : ''}`}>
            <IconFlame size={15} />
            Серия: <b className="num">{overall.streak}</b> {pluralDays(overall.streak)}
          </span>
          <span className="side-version">Lexi 2.1 · работает офлайн</span>
        </div>
      </aside>

      <div className="main-col" inert={showOnboarding}>
        <header className="topbar">
          <Brand compact />
          <div className="topbar-right">
            {overall.streak > 0 && (
              <span className="top-chip top-chip--streak" title="Серия дней подряд">
                <IconFlame size={15} />
                <b className="num">{overall.streak}</b>
              </span>
            )}
            <ProgressRing
              value={goalRatio}
              size={38}
              stroke={4}
              color={overall.goalReached ? 'var(--know)' : 'var(--accent)'}
              ariaLabel={`Цель на сегодня: ${overall.todayReviewed} из ${overall.dailyGoal}`}
            >
              <span className="top-ring-num num">{overall.todayReviewed}</span>
            </ProgressRing>
          </div>
        </header>

        <main className="main" id="main">
          {tab === 'study' && (
            <StudyScreen
              progress={progress}
              config={hubConfig}
              onConfigChange={handleConfigChange}
              onUpdateSettings={updateSettings}
              onStart={handleStart}
              onStartIds={handleStartIds}
              onToggleFavorite={handleToggleFavorite}
              onAgain={() => again()}
              onRetryHard={() => retryHard()}
              onDismissSummary={study.dismissSummary}
              session={session}
              summary={summary}
              currentWord={currentWord}
              onSwipe={study.swipe}
              onUndo={study.undo}
              onExit={study.exit}
            />
          )}
          {tab === 'dictionary' && (
            <DictionaryScreen progress={progress} onToggleFavorite={handleToggleFavorite} />
          )}
          {tab === 'progress' && <ProgressScreen progress={progress} />}
          {tab === 'settings' && (
            <SettingsScreen
              progress={progress}
              onUpdateSettings={updateSettings}
              onExport={handleExport}
              onImportFile={handleImportFile}
              onReset={handleReset}
              installAvailable={installAvailable}
              onInstall={handleInstall}
              standalone={standalone}
            />
          )}
        </main>
      </div>

      <nav className="dock" aria-label="Основная навигация" inert={showOnboarding}>
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className={`dock-item${tab === id ? ' is-active' : ''}`}
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => selectTab(id)}
            data-testid={`dock-${id}`}
          >
            <Icon size={21} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {toast && (
        <div key={toast.id} className={`toast toast--${toast.tone}`} role="status" aria-live="polite">
          {toast.text}
        </div>
      )}

      {showOnboarding && (
        <Onboarding
          initialDirection={progress.settings.direction}
          initialGoal={progress.settings.dailyGoal}
          initialTopics={progress.settings.topics}
          initialCardMode={progress.settings.cardMode}
          initialFormat={progress.settings.sessionFormat}
          onComplete={handleOnboarding}
        />
      )}
    </div>
  );
}
