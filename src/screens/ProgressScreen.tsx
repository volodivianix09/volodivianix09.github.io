import { useMemo, type CSSProperties } from 'react';
import type { ProgressData, TopicId, TopicProgress } from '../types';
import { TOPICS } from '../data/topics';
import { ALL_TOPIC_IDS, TOPIC_STATS, WORDS_TOTAL, topicOfWordId } from '../data';
import { activity, overallStats } from '../lib/stats';
import { pluralDays } from '../lib/text';
import {
  IconBolt,
  IconCheck,
  IconChart,
  IconFlame,
  IconTarget,
} from '../components/Icons';

interface ProgressScreenProps {
  progress: ProgressData;
}

export function ProgressScreen({ progress }: ProgressScreenProps) {
  const now = Date.now();
  const overall = useMemo(() => overallStats(progress, now, WORDS_TOTAL), [progress, now]);
  const days = useMemo(() => activity(progress.days, now, 14), [progress.days, now]);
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

  return (
    <section className="screen screen-enter progress-screen" aria-labelledby="progress-title">
      <header className="screen-head">
        <h1 id="progress-title" className="screen-title">
          Прогресс
        </h1>
        <p className="screen-sub">Слова, серия и активность — всё, что важно видеть.</p>
      </header>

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
          <p className="stat-sub">верных свайпов «Знаю»</p>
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
                ? `${totalActivity} свайпов за две недели`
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
                title={`${d.key}: ${d.reviewed} свайпов, знаю — ${d.known}`}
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
          свайпнуть влево, слово вернётся в этом же подходе, а потом снова встанет в очередь на повторение.
        </p>
      </article>
    </section>
  );
}
