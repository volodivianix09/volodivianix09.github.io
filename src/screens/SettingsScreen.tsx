import { useEffect, useRef, useState } from 'react';
import type { ProgressData, SessionFormat, Settings, ThemeMode } from '../types';
import { TopicPicker, selectedTopicsLabel } from '../components/TopicPicker';
import {
  IconDownload,
  IconInstall,
  IconMonitor,
  IconMoon,
  IconSun,
  IconTrash,
  IconUpload,
} from '../components/Icons';

interface SettingsScreenProps {
  progress: ProgressData;
  onUpdateSettings: (patch: Partial<Settings>) => void;
  onExport: () => void;
  onImportFile: (file: File) => void;
  onReset: () => void;
  installAvailable: boolean;
  onInstall: () => void;
  standalone: boolean;
}

const GOALS = [10, 20, 30, 50] as const;

const FORMATS: { id: SessionFormat; label: string }[] = [
  { id: 'cards', label: 'Карточки' },
  { id: 'choice', label: 'Тест' },
  { id: 'typing', label: 'Печать' },
  { id: 'listening', label: 'Аудио' },
  { id: 'mixed', label: 'Микс' },
];

const THEMES: { id: ThemeMode; label: string; Icon: typeof IconSun }[] = [
  { id: 'system', label: 'Системная', Icon: IconMonitor },
  { id: 'light', label: 'Светлая', Icon: IconSun },
  { id: 'dark', label: 'Тёмная', Icon: IconMoon },
];

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      onClick={() => onChange(!checked)}
    />
  );
}

export function SettingsScreen({
  progress,
  onUpdateSettings,
  onExport,
  onImportFile,
  onReset,
  installAvailable,
  onInstall,
  standalone,
}: SettingsScreenProps) {
  const { settings } = progress;
  const showCardMode = settings.sessionFormat === 'cards' || settings.sessionFormat === 'mixed';
  const [installHelp, setInstallHelp] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const resetBtnRef = useRef<HTMLButtonElement>(null);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);

  // Подтверждение сброса: фокус на «Да, сбросить», после отмены/подтверждения — обратно на «Сбросить».
  useEffect(() => {
    if (confirmReset) {
      wasConfirming.current = true;
      confirmBtnRef.current?.focus();
    } else if (wasConfirming.current) {
      wasConfirming.current = false;
      resetBtnRef.current?.focus();
    }
  }, [confirmReset]);

  return (
    <section className="screen screen-enter settings-screen" aria-labelledby="settings-title">
      <header className="screen-head">
        <h1 id="settings-title" className="screen-title">
          Настройки
        </h1>
        <p className="screen-sub">Подстрой Lexi под себя — всё хранится только на этом устройстве.</p>
      </header>

      <article className="panel-card card-panel set-card">
        <h2 className="panel-title">Обучение</h2>

        <div className="set-row">
          <div className="set-row-text">
            <span className="set-name">Направление</span>
            <span className="set-desc">Какое слово видно на лицевой стороне карточки</span>
          </div>
          <div className="seg" role="group" aria-label="Направление перевода">
            <button
              type="button"
              className={`seg-btn${settings.direction === 'en-ru' ? ' is-active' : ''}`}
              aria-pressed={settings.direction === 'en-ru'}
              onClick={() => onUpdateSettings({ direction: 'en-ru' })}
            >
              EN → RU
            </button>
            <button
              type="button"
              className={`seg-btn${settings.direction === 'ru-en' ? ' is-active' : ''}`}
              aria-pressed={settings.direction === 'ru-en'}
              onClick={() => onUpdateSettings({ direction: 'ru-en' })}
            >
              RU → EN
            </button>
          </div>
        </div>

        {showCardMode && (
          <div className="set-row">
            <div className="set-row-text">
              <span className="set-name">Показ перевода</span>
              <span className="set-desc">
                С переводом — слово, перевод и пример видны сразу. Без перевода — сначала вспомни сам, потом открой
                перевод нажатием.
              </span>
            </div>
            <div className="seg" role="group" aria-label="Режим карточек">
              <button
                type="button"
                className={`seg-btn${settings.cardMode === 'visible' ? ' is-active' : ''}`}
                aria-pressed={settings.cardMode === 'visible'}
                data-testid="settings-cardmode-visible"
                onClick={() => onUpdateSettings({ cardMode: 'visible' })}
              >
                С переводом
              </button>
              <button
                type="button"
                className={`seg-btn${settings.cardMode === 'quiz' ? ' is-active' : ''}`}
                aria-pressed={settings.cardMode === 'quiz'}
                data-testid="settings-cardmode-quiz"
                onClick={() => onUpdateSettings({ cardMode: 'quiz' })}
              >
                Без перевода
              </button>
            </div>
          </div>
        )}

        <div className="set-row set-row--column">
          <div className="set-row-text">
            <span className="set-name">Формат подхода</span>
            <span className="set-desc">
              Как проверять слова: свайпы, выбор перевода, печать по памяти, аудирование или чередование всех
              форматов.
            </span>
          </div>
          <div className="seg seg--wide seg--compact format-seg" role="group" aria-label="Формат подхода">
            {FORMATS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`seg-btn${settings.sessionFormat === f.id ? ' is-active' : ''}`}
                aria-pressed={settings.sessionFormat === f.id}
                data-testid={`settings-format-${f.id}`}
                onClick={() => onUpdateSettings({ sessionFormat: f.id })}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="set-row set-row--column">
          <div className="set-row-text">
            <span className="set-name">Мои темы</span>
            <span className="set-desc">
              Отметь галочками темы, слова из которых попадают в подборки. Сейчас: {selectedTopicsLabel(settings.topics)}.
            </span>
          </div>
          <TopicPicker
            selected={settings.topics}
            onChange={(topics) => onUpdateSettings({ topics })}
            wrap
            ariaLabel="Мои темы"
          />
        </div>
      </article>

      <article className="panel-card card-panel set-card">
        <h2 className="panel-title">Цель и отклик</h2>
        <div className="set-row">
          <div className="set-row-text">
            <span className="set-name">Дневная цель</span>
            <span className="set-desc">Сколько слов разбирать за день</span>
          </div>
          <div className="seg" role="group" aria-label="Дневная цель">
            {GOALS.map((g) => (
              <button
                key={g}
                type="button"
                className={`seg-btn${settings.dailyGoal === g ? ' is-active' : ''}`}
                aria-pressed={settings.dailyGoal === g}
                onClick={() => onUpdateSettings({ dailyGoal: g })}
              >
                {g}
              </button>
            ))}
          </div>
        </div>

        <div className="set-row">
          <div className="set-row-text">
            <span className="set-name">Автопроизношение</span>
            <span className="set-desc">Озвучивать английское слово голосом браузера</span>
          </div>
          <Toggle
            checked={settings.autoSpeak}
            onChange={(v) => onUpdateSettings({ autoSpeak: v })}
            label="Автопроизношение"
          />
        </div>

        <div className="set-row">
          <div className="set-row-text">
            <span className="set-name">Вибрация</span>
            <span className="set-desc">Лёгкий отклик при свайпе и перевороте</span>
          </div>
          <Toggle checked={settings.haptics} onChange={(v) => onUpdateSettings({ haptics: v })} label="Вибрация" />
        </div>

        <div className="set-row">
          <div className="set-row-text">
            <span className="set-name">Звуковые сигналы</span>
            <span className="set-desc">Короткие тона при верном и неверном ответе в тесте и печати</span>
          </div>
          <Toggle checked={settings.sound} onChange={(v) => onUpdateSettings({ sound: v })} label="Звуковые сигналы" />
        </div>
      </article>

      <article className="panel-card card-panel set-card">
        <h2 className="panel-title">Оформление</h2>
        <div className="set-row set-row--column">
          <div className="set-row-text">
            <span className="set-name">Тема</span>
            <span className="set-desc">Карточки всегда остаются «бумажными» — меняется только сцена вокруг</span>
          </div>
          <div className="seg seg--wide theme-seg" role="group" aria-label="Тема оформления">
            {THEMES.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                className={`seg-btn${settings.theme === id ? ' is-active' : ''}`}
                aria-pressed={settings.theme === id}
                onClick={() => onUpdateSettings({ theme: id })}
              >
                <Icon size={17} />
                {label}
              </button>
            ))}
          </div>
        </div>
      </article>

      <article className="panel-card card-panel set-card">
        <h2 className="panel-title">Приложение</h2>
        <div className="set-row">
          <div className="set-row-text">
            <span className="set-name">Lexi как приложение</span>
            <span className="set-desc">
              {standalone
                ? 'Lexi уже открыта как приложение — можно учить офлайн.'
                : installAvailable
                  ? 'Установи на устройство: работает офлайн и открывается с домашнего экрана.'
                  : 'В меню браузера выбери «Установить приложение» или «На экран „Домой“» — Lexi работает офлайн.'}
            </span>
          </div>
          {!standalone &&
            (installAvailable ? (
              <button type="button" className="btn btn-soft" onClick={onInstall}>
                <IconInstall size={19} />
                Установить
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-soft"
                onClick={() => setInstallHelp((v) => !v)}
                aria-expanded={installHelp}
                aria-controls="install-help"
                data-testid="install-help-toggle"
              >
                <IconInstall size={19} />
                Как установить
              </button>
            ))}
        </div>
        {!standalone && !installAvailable && installHelp && (
          <div className="install-help" id="install-help">
            <p className="install-help-title">Три шага — и Lexi на домашнем экране</p>
            <ul className="install-help-list">
              <li>
                <b>iPhone и iPad (Safari).</b> Нажми «Поделиться» <span aria-hidden="true">⎋</span> → «На экран „Домой“» → «Добавить».
              </li>
              <li>
                <b>Android (Chrome).</b> Открой меню ⋮ → «Установить приложение» или «Добавить на главный экран».
              </li>
              <li>
                <b>Компьютер (Chrome, Edge).</b> Нажми значок установки в адресной строке или меню → «Установить Lexi».
              </li>
            </ul>
            <p className="install-help-note">После установки Lexi открывается в отдельном окне и работает без интернета.</p>
          </div>
        )}
      </article>

      <article className="panel-card card-panel set-card">
        <h2 className="panel-title">Данные</h2>
        <div className="set-row">
          <div className="set-row-text">
            <span className="set-name">Экспорт прогресса</span>
            <span className="set-desc">Скачай резервную копию в JSON: слова, серия и настройки</span>
          </div>
          <button type="button" className="btn btn-soft" onClick={onExport}>
            <IconDownload size={18} />
            Экспорт
          </button>
        </div>

        <div className="set-row">
          <div className="set-row-text">
            <span className="set-name">Импорт прогресса</span>
            <span className="set-desc">Загрузи резервную копию из файла — текущий прогресс заменится</span>
          </div>
          <button type="button" className="btn btn-soft" onClick={() => fileRef.current?.click()}>
            <IconUpload size={18} />
            Импорт
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onImportFile(file);
              e.target.value = '';
            }}
          />
        </div>

        <div className="set-row set-row--danger">
          <div className="set-row-text">
            <span className="set-name">Сбросить прогресс</span>
            <span className="set-desc">Удалит все повторения, статистику и серию. Настройки останутся.</span>
          </div>
          {!confirmReset ? (
            <button
              type="button"
              className="btn btn-danger"
              ref={resetBtnRef}
              onClick={() => setConfirmReset(true)}
            >
              <IconTrash size={18} />
              Сбросить
            </button>
          ) : (
            <div
              className="confirm-box"
              role="alertdialog"
              aria-label="Подтверждение сброса прогресса"
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setConfirmReset(false);
                }
              }}
            >
              <span className="confirm-text">Точно сбросить всё?</span>
              <button
                type="button"
                className="btn btn-danger"
                ref={confirmBtnRef}
                onClick={() => {
                  onReset();
                  setConfirmReset(false);
                }}
                data-testid="confirm-reset"
              >
                Да, сбросить
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmReset(false)}>
                Отмена
              </button>
            </div>
          )}
        </div>
      </article>

      <article className="panel-card card-panel set-card about-card">
        <h2 className="panel-title">О Lexi</h2>
        <div className="about-grid">
          <div className="about-item">
            <b>Метод интервальных повторений</b>
            <p>Каждое слово возвращается перед тем, как забыться: 1 день → 3 дня → 7 дней → 3 недели → дальше. Ответ «не знаю» возвращает слово в текущий подход.</p>
          </div>
          <div className="about-item">
            <b>Приватность по умолчанию</b>
            <p>Прогресс, настройки и избранное хранятся только в этом браузере. Ни аккаунта, ни серверов, ни рекламы — работает офлайн.</p>
          </div>
          <div className="about-item">
            <b>Четыре формата тренировки</b>
            <p>Карточки для узнавания, тест для быстрой проверки, печать для активного припоминания и аудирование для понимания на слух.</p>
          </div>
          <div className="about-item">
            <b>Горячие клавиши</b>
            <p>На компьютере: ← / → — повторить / знаю, Пробел — перевернуть карточку, 1–4 — выбрать вариант, Z — вернуть, Esc — выйти.</p>
          </div>
        </div>
      </article>

      <p className="settings-foot">
        Lexi 2.1 · Слова, которые остаются. Прогресс хранится только в этом браузере. Примеры предложений: Tatoeba
        (CC BY 2.0 FR).
      </p>
    </section>
  );
}
