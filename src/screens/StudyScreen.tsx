import type { Direction, ProgressData, SessionConfig, Settings, SwipeDir, Word } from '../types';
import type { ActiveSession, SummaryState } from '../hooks/useStudySession';
import { currentStreak } from '../lib/stats';
import { StudyHub } from './StudyHub';
import { SessionView } from './SessionView';
import { SummaryView } from './SummaryView';

interface StudyScreenProps {
  progress: ProgressData;
  config: SessionConfig;
  onConfigChange: (patch: Partial<SessionConfig>) => void;
  onUpdateSettings: (patch: Partial<Settings>) => void;
  onStart: (config: SessionConfig, direction: Direction, pool: Word[]) => boolean;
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
      onStart={(pool) => onStart(config, progress.settings.direction, pool)}
    />
  );
}
