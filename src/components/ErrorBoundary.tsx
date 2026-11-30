import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = { error: null };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('MotoChrono render error:', error, info);
  }

  private handleResetAndReload = async () => {
    try {
      localStorage.removeItem('moto_chrono_sessions_v1');
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      // Ignore cleanup failures
    }
    window.location.reload();
  };

  public render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#080A0D] p-6 text-center text-slate-100">
          <div className="max-w-md rounded-2xl border border-rose-500/40 bg-[#0C1017] p-6 shadow-xl">
            <h1 className="display-heading text-lg font-bold uppercase tracking-wider text-rose-400">
              MotoChrono Recovery
            </h1>
            <p className="mt-2 text-xs text-slate-300">{this.state.error.message}</p>
            <button
              type="button"
              onClick={() => void this.handleResetAndReload()}
              className="mt-4 rounded-xl bg-amber-500 px-4 py-2 text-xs font-extrabold uppercase text-slate-950 hover:bg-amber-400"
            >
              Reset Cache & Reload
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
