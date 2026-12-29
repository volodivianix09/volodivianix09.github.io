import { useMemo, useState, type CSSProperties } from 'react';
import type { ProgressData, TopicId, TopicProgress } from '../types';
import { TOPICS } from '../data/topics';
import { ALL_TOPIC_IDS, TOPIC_STATS, WORDS_TOTAL, topicOfWordId } from '../data';
import { activity, dayKey, overallStats } from '../lib/stats';
import { levelForXp } from '../lib/level';
import { achievementStatuses, type AchievementIcon, type AchievementStatus } from '../lib/achievements';
import { renderShareCard, shareOrDownloadPng, shareText } from '../lib/share-card';
import { pluralDays, pluralWords } from '../lib/text';
import {
  IconBolt,
  IconBook,
  IconCheck,
  IconChart,
  IconClock,
  IconFlame,
  IconSparkle,
  IconStar,
  IconTarget,
} from '../components/Icons';

interface ProgressScreenProps {
  progress: ProgressData;
}

const ACH_ICONS: Record<AchievementIcon, typeof IconSparkle> = {
  spark: IconSparkle,
  flame: IconFlame,
  book: IconBook,
  target: IconTarget,
  bolt: IconBolt,
  crown: IconSparkle,
  star: IconSparkle,
  calendar: IconClock,
  heart: IconStar,
  trophy: IconCheck,
};

type ShareState = 'idle' | 'busy' | 'shared' | 'downloaded' | 'failed';

function pluralForm(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

function metricLabel(a: AchievementStatus): string {
  if (a.metric === 'accuracy') return `${Math.round(a.value * 100)}% из ${Math.round(a.target * 100)}%`;
  return `${Math.round(a.value)} из ${Math.round(a.target)}`;
}

export function ProgressScreen({ progress }: ProgressScreenProps) {
  const now = Date.now();
  const overall = useMemo(() => overallStats(progress, now, WORDS_TOTAL), [progress, now]);
  const level = useMemo(() => levelForXp(overall.xp), [overall.xp]);
  const days = useMemo(() => activity(progress.days, now, 14), [progress.days, now]);
  const achievements = useMemo(() => achievementStatuses(progress, overall, now), [progress, overall, now]);
  const [shareState, setShareState] = useState<ShareState>('idle');
  const [showAllAch, setShowAllAch] = useState(false);

  // Прогресс по темам считается по префиксу id слова (`<topic>-NNN`), без загрузки всей базы.
  const topics = useMemo(() => {
    const acc = {} as Record<TopicId, TopicProgress>;
    for (const id of ALL_TOPIC_IDS) {
      const total = TOPIC_STATS[id]?.total ?? 0;
      acc[id] = { total, mastered: 0, learning: 0, fresh: total };
    }
    for (const [wordId, card] of Object.entries(progress.cards)) {
      const topic = topicOfWordId(wordId);
      if (!topic || card.lastReviewedAt === null) continue;
      const p = acc[topic];
      p.fresh = Math.max(0, p.fresh - 1);
      if (card.phase === 'mastered') p.mastered += 1;
      else p.learning += 1;
    }
    return acc;
  }, [progress.cards]);

  const maxReviews = Math.max(1, ...days.map((d) => d.reviewed));
  const accuracyPct = Math.round(overall.accuracy * 100);
  const masteredRatio = overall.totalWords > 0 ? overall.mastered / overall.totalWords : 0;
  const totalActivity = days.reduce((sum, d) => sum + d.reviewed, 0);
  const week = days.slice(-7);
  const weekReviews = week.reduce((sum, d) => sum + d.reviewed, 0);
  const activeDays = week.filter((d) => d.reviewed > 0).length;
  const allDayStats = Object.values(progress.days).filter((d) => d && d.reviewed > 0);
  const unlockedCount = achievements.filter((a) => a.unlocked).length;
  // В свёрнутом виде показываем все открытые награды и две ближайшие цели.
  const nextLocked = achievements.filter((a) => !a.unlocked);
  const visibleAchievements = showAllAch
    ? achievements
    : [...achievements.filter((a) => a.unlocked), ...nextLocked.slice(0, 2)];

  let forecast = 'Позанимайся ещё пару дней — и Lexi покажет твой темп и следующую цель.';
  if (overall.mastered >= 10 && allDayStats.length >= 2) {
    const pace = overall.mastered / allDayStats.length;
    if (overall.mastered >= overall.totalWords) {
      forecast = 'Весь словарь уже освоен. Невероятный результат!';
    } else if (pace > 0) {
      const milestones: { goal: number; label: string }[] = [
        { goal: 50, label: '50 слов' },
        { goal: 100, label: '100 слов' },
        { goal: 500, label: '500 слов' },
        { goal: 1000, label: '1 000 слов' },
        { goal: 2500, label: '2 500 слов' },
        { goal: overall.totalWords, label: 'весь словарь' },
      ];
      const next = milestones.find((m) => m.goal > overall.mastered) ?? milestones[milestones.length - 1];
      const daysNeeded = Math.max(1, Math.ceil((next.goal - overall.mastered) / pace));
      const paceLabel = pace.toFixed(1).replace('.', ',');
      const paceWord = Number.isInteger(pace) && pace === 1 ? 'слово' : 'слова';
      let span: string;
      if (daysNeeded <= 60) {
        span = `примерно ${daysNeeded} ${pluralDays(daysNeeded)}`;
      } else if (daysNeeded <= 730) {
        const months = Math.round(daysNeeded / 30);
        span = `примерно ${months} ${pluralForm(months, 'месяц', 'месяца', 'месяцев')}`;
      } else {
        const years = Math.max(1, Math.round(daysNeeded / 365));
        span = `примерно ${years} ${pluralForm(years, 'год', 'года', 'лет')}`;
      }
      forecast = `Темп: ${paceLabel} ${paceWord} в день. До отметки «${next.label}» — ${span}.`;
    }
  }

  const handleShare = async () => {
    if (shareState === 'busy') return;
    setShareState('busy');
    try {
      const data = {
        levelTitle: level.title,
        levelNumber: level.number,
        xp: overall.xp,
        mastered: overall.mastered,
        learning: overall.learning,
        streak: overall.streak,
        accuracy: overall.accuracy,
        totalWords: overall.totalWords,
        dateLabel: new Date(now).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }),
      };
      const blob = await renderShareCard(data);
      if (!blob) {
        setShareState('failed');
        return;
      }
      const res = await shareOrDownloadPng(blob, `lexi-progress-${dayKey(now)}.png`, shareText(data));
      setShareState(res);
    } catch {
      setShareState('failed');
    }
  };

  return (
    <section className="screen screen-enter progress-screen" aria-labelledby="progress-title">
      <header className="screen-head">
        <h1 id="progress-title" className="screen-title">
          Прогресс
        </h1>
        <p className="screen-sub">Слова, серия и активность — всё, что важно видеть.</p>
      </header>

      <article className="level-card card-panel" aria-label={`Уровень ${level.number}: ${level.title}`}>
        <div className="level-badge" aria-hidden="true">
          <span className="level-badge-num num">{level.number}</span>
          <span className="level-badge-label">уровень</span>
        </div>
        <div className="level-main">
          <div className="level-row">
            <div>
              <p className="level-eyebrow">Текущий ранг</p>
              <h2 className="level-title">{level.title}</h2>
            </div>
            <div className="level-xp">
              <b className="num">{overall.xp.toLocaleString('ru-RU')}</b> XP
            </div>
          </div>
          <div
            className="level-bar"
            role="progressbar"
            aria-label="Прогресс до следующего уровня"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(level.progress * 100)}
          >
            <span style={{ transform: `scaleX(${level.progress})` }} />
          </div>
          <p className="level-next">
            {level.nextXp !== null
              ? `До ${level.number + 1}-го уровня — ${level.toNext} XP. Каждое верное слово приближает к новой ступени.`
              : 'Максимальный уровень достигнут. Ты — легенда Lexi.'}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-soft level-share"
          onClick={handleShare}
          disabled={shareState === 'busy'}
          data-testid="share-progress"
        >
          <IconSparkle size={17} />
          {shareState === 'busy' ? 'Готовим карточку…' : 'Поделиться'}
        </button>
      </article>
      {shareState === 'shared' && (
        <p className="share-status" role="status">
          Карточка прогресса отправлена.
        </p>
      )}
      {shareState === 'downloaded' && (
        <p className="share-status" role="status">
          Карточка прогресса сохранена в загрузки — можно выложить в соцсети.
        </p>
      )}
      {shareState === 'failed' && (
        <p className="share-status share-status--bad" role="status">
          Не получилось создать карточку в этом браузере.
        </p>
      )}

      <div className="stats-grid">
        <article className="stat-card card-panel" style={{ '--tone': 'var(--know)' } as CSSProperties}>
          <div className="stat-top">
            <span className="stat-icon">
              <IconCheck size={19} />
            </span>
            <span className="stat-label">Освоено слов</span>
          </div>
          <p className="stat-value num">
            {overall.mastered}
            <small> / {overall.totalWords}</small>
          </p>
          <div className="stat-bar" aria-hidden="true">
            <span style={{ transform: `scaleX(${masteredRatio})` }} />
          </div>
          <p className="stat-sub">закреплены надолго</p>
        </article>

        <article className="stat-card card-panel" style={{ '--tone': 'var(--accent)' } as CSSProperties}>
          <div className="stat-top">
            <span className="stat-icon">
              <IconTarget size={19} />
            </span>
            <span className="stat-label">Точность</span>
          </div>
          <p className="stat-value num">{accuracyPct}%</p>
          <div className="stat-bar" aria-hidden="true">
            <span style={{ transform: `scaleX(${overall.accuracy})` }} />
          </div>
          <p className="stat-sub">верных ответов</p>
        </article>

        <article className="stat-card card-panel" style={{ '--tone': 'var(--sun)' } as CSSProperties}>
          <div className="stat-top">
            <span className="stat-icon">
              <IconFlame size={19} />
            </span>
            <span className="stat-label">Серия</span>
          </div>
          <p className="stat-value num">
            {overall.streak}
            <small> {pluralDays(overall.streak)}</small>
          </p>
          <div className="stat-bar" aria-hidden="true">
            <span style={{ transform: `scaleX(${Math.min(1, overall.streak / 7)})` }} />
          </div>
          <p className="stat-sub">рекорд — {overall.bestStreak} {pluralDays(overall.bestStreak)}</p>
        </article>

        <article className="stat-card card-panel" style={{ '--tone': 'var(--accent-2)' } as CSSProperties}>
          <div className="stat-top">
            <span className="stat-icon">
              <IconBolt size={19} />
            </span>
            <span className="stat-label">Опыт</span>
          </div>
          <p className="stat-value num">
            {overall.xp}
            <small> XP</small>
          </p>
          <div className="stat-bar" aria-hidden="true">
            <span style={{ transform: `scaleX(${Math.min(1, (overall.todayReviewed / Math.max(1, overall.dailyGoal)) || 0)})` }} />
          </div>
          <p className="stat-sub">
            сегодня {overall.todayReviewed} из {overall.dailyGoal} по цели
          </p>
        </article>
      </div>

      <article className="panel-card card-panel">
        <div className="panel-head">
          <div>
            <h2 className="panel-title">Активность за 14 дней</h2>
            <p className="panel-sub">
              {totalActivity > 0
                ? `${totalActivity} ${pluralWords(totalActivity)} за две недели · за 7 дней — ${weekReviews}${activeDays > 0 ? `, ${activeDays} ${pluralDays(activeDays)} с занятиями` : ''}`
                : 'Пройди первый подход — и здесь появится твоя динамика.'}
            </p>
          </div>
          <span className="panel-icon">
            <IconChart size={19} />
          </span>
        </div>

        <div className="chart" role="img" aria-label={`Активность за 14 дней: ${days.map((d) => `${d.label} ${d.reviewed}`).join(', ')}`}>
          {days.map((d) => {
            const h = d.reviewed > 0 ? Math.max(10, Math.round((d.reviewed / maxReviews) * 100)) : 4;
            return (
              <div
                key={d.key}
                className={`chart-col${d.isToday ? ' is-today' : ''}${d.reviewed > 0 ? ' has-data' : ''}`}
                title={`${d.key}: ${d.reviewed} ответов, знаю — ${d.known}`}
              >
                <span className="chart-val num">{d.reviewed > 0 ? d.reviewed : ''}</span>
                <span className="chart-track">
                  <span className="chart-bar" style={{ height: `${h}%` }} />
                </span>
                <span className="chart-label">{d.label}</span>
              </div>
            );
          })}
        </div>
        <p className="forecast">
          <IconSparkle size={15} /> {forecast}
        </p>
      </article>

      <article className="panel-card card-panel ach-panel">
        <div className="panel-head">
          <div>
            <h2 className="panel-title">Достижения</h2>
            <p className="panel-sub">
              {unlockedCount > 0
                ? `Открыто ${unlockedCount} из ${achievements.length}. Каждая награда — за реальный прогресс.`
                : `Всего ${achievements.length} наград. Первая — совсем рядом.`}
            </p>
          </div>
          <span className="ach-count num">
            {unlockedCount}/{achievements.length}
          </span>
        </div>
        <ul className="ach-grid">
          {visibleAchievements.map((a) => {
            const Icon = ACH_ICONS[a.icon] ?? IconSparkle;
            const pct = Math.round(a.ratio * 100);
            return (
              <li
                key={a.id}
                className={`ach-card${a.unlocked ? ' is-unlocked' : ''}`}
                data-testid={`ach-${a.id}`}
                aria-label={`${a.title}: ${a.description}${a.unlocked ? ' — получено' : ` — прогресс ${pct}%`}`}
              >
                <span className="ach-icon">
                  <Icon size={19} />
                </span>
                <span className="ach-text">
                  <b>{a.title}</b>
                  <span>{a.description}</span>
                  {!a.unlocked && <span className="ach-metric num">{metricLabel(a)}</span>}
                </span>
                {!a.unlocked && (
                  <span className="ach-progress" aria-hidden="true">
                    <span style={{ transform: `scaleX(${a.ratio})` }} />
                  </span>
                )}
                {a.unlocked && <span className="ach-check" aria-hidden="true"><IconCheck size={13} /></span>}
              </li>
            );
          })}
        </ul>
        {(nextLocked.length > 2 || showAllAch) && (
          <div className="ach-more">
            <button
              type="button"
              className="btn btn-soft"
              onClick={() => setShowAllAch((v) => !v)}
              aria-expanded={showAllAch}
              data-testid="ach-toggle"
            >
              {showAllAch ? 'Свернуть достижения' : `Показать все достижения · ${achievements.length}`}
            </button>
          </div>
        )}
      </article>

      <article className="panel-card card-panel">
        <div className="panel-head">
          <div>
            <h2 className="panel-title">По темам</h2>
            <p className="panel-sub">Освоенные слова отмечены как «Освоено» после четырёх верных повторений.</p>
          </div>
        </div>

        <ul className="topic-progress">
          {TOPICS.map((t) => {
            const p = topics[t.id] ?? { total: 0, mastered: 0, learning: 0, fresh: 0 };
            const pct = p.total > 0 ? p.mastered / p.total : 0;
            return (
              <li key={t.id} className="topic-progress-row" style={{ '--hue': t.hue } as CSSProperties}>
                <span className="topic-progress-name">
                  <i className="topic-dot" />
                  {t.ru}
                </span>
                <span className="topic-progress-bar" aria-hidden="true">
                  <span style={{ transform: `scaleX(${pct})` }} />
                </span>
                <span className="topic-progress-count num">
                  {p.mastered}
                  <small>/{p.total}</small>
                </span>
              </li>
            );
          })}
        </ul>
      </article>

      <article className="algo-note card-panel">
        <h2 className="algo-title">Как Lexi запоминает слова</h2>
        <p className="algo-text">
          «Знаю» — и слово возвращается всё реже: <b>1 д</b> → <b>3 д</b> → <b>7 д</b> → <b>3 нед</b> → дальше. Если
          ответить неверно, слово вернётся в этом же подходе, а потом снова встанет в очередь на повторение.
        </p>
      </article>
    </section>
  );
}
