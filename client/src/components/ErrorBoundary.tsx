import { Component, type ErrorInfo, type ReactNode } from 'react';

type ErrorBoundaryProps = { children: ReactNode };
type ErrorBoundaryState = { hasError: boolean };

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Ошибка отображения приложения:', error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return <main className="flex min-h-screen items-center justify-center bg-[#0b0d12] px-6 text-center text-white">
        <section className="max-w-sm">
          <h1 className="text-2xl font-bold">Не удалось открыть игру</h1>
          <p className="mt-3 text-sm text-slate-400">Попробуйте перезагрузить страницу.</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-6 rounded-xl bg-violet-300 px-5 py-3 text-sm font-bold text-slate-950">Перезагрузить страницу</button>
        </section>
      </main>;
    }
    return this.props.children;
  }
}
