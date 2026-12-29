import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Brand } from './Brand';

interface Props {
  children: ReactNode;
}

interface State {
  failed: boolean;
}

/**
 * Страховка от неожиданных ошибок интерфейса: вместо белого экрана —
 * понятное сообщение и кнопка перезагрузки. Прогресс в localStorage не теряется.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Не отправляем данные наружу — всё локально; оставляем след для отладки.
    try {
      console.error('Lexi crashed:', error, info.componentStack);
    } catch {
      /* консоль недоступна */
    }
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="crash" role="alert">
        <div className="crash-card card-panel">
          <Brand />
          <h1 className="crash-title">Что-то пошло не так</h1>
          <p className="crash-text">
            Прогресс сохранён на этом устройстве. Перезагрузи страницу — и продолжим с того же места.
          </p>
          <button type="button" className="btn btn-primary crash-btn" onClick={() => window.location.reload()}>
            Перезагрузить Lexi
          </button>
        </div>
      </div>
    );
  }
}
