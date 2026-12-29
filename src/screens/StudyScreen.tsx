import type { Direction, ProgressData, SessionConfig, Settings, SwipeDir, Word } from '../types';
import type { ActiveSession, SummaryState } from '../hooks/useStudySession';
import { currentStreak, dayKey } from '../lib/stats';
import { StudyHub } from './StudyHub';
import { SessionView } from './SessionView';
import { SummaryView } from './SummaryView';

interface StudyScreenProps {
  progress: ProgressData;
  config: SessionConfig;
  onConfigChange: (patch: Partial<SessionConfig>) => void;
  onUpdateSettings: (patch: Partial<Settings>) => void;
  onStart: (config: SessionConfig, direction: Direction, pool: Word[]) => boolean;
  onStartIds: (ids: string[], config: SessionConfig, direction: Direction, pool: Word[]) => boolean;
  onToggleFavorite: (wordId: string) => void;
  onAgain: () => boolean;
  onRetryHard: () => boolean;
  onDismissSummary: () => void;
  session: ActiveSession | null;
  summary: SummaryState | null;
  currentWord: Word | null;
  onSwipe: (dir: SwipeDir, wordId?: string) => void;
  onUndo: () => void;
  onExit: () => void;
}

export function StudyScreen({
  progress,
  config,
  onConfigChange,
  onUpdateSettings,
  onStart,
  onStartIds,
  onToggleFavorite,
  onAgain,
  onRetryHard,
  onDismissSummary,
  session,
  summary,
  currentWord,
  onSwipe,
  onUndo,
  onExit,
}: StudyScreenProps) {
  if (session && currentWord) {
    return (
      <SessionView
        session={session}
        word={currentWord}
        cardMode={progress.settings.cardMode}
        showHints={!progress.settings.firstLessonDone}
        autoSpeak={progress.settings.autoSpeak}
        haptics={progress.settings.haptics}
        sound={progress.settings.sound}
        onSwipe={onSwipe}
        onUndo={onUndo}
        onExit={onExit}
      />
    );
  }

  if (summary) {
    return (
      <SummaryView
        summary={summary}
        streak={currentStreak(progress.days, Date.now())}
        todayReviewed={progress.days[dayKey(Date.now())]?.reviewed ?? 0}
        dailyGoal={progress.settings.dailyGoal}
        onAgain={() => {
          onAgain();
        }}
        onRetryHard={() => {
          onRetryHard();
        }}
        onHome={onDismissSummary}
      />
    );
  }

  return (
    <StudyHub
      progress={progress}
      config={config}
      onConfigChange={onConfigChange}
      onUpdateSettings={onUpdateSettings}
      onStart={(pool) =>
        onStart({ ...config, format: progress.settings.sessionFormat }, progress.settings.direction, pool)
      }
      onStartIds={(ids, cfg, pool) => onStartIds(ids, cfg, progress.settings.direction, pool)}
      onToggleFavorite={onToggleFavorite}
    />
  );
}
