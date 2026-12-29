import { Component, useCallback, useEffect, useState, type ReactNode } from 'react';
import { library } from '../library/db';
import { LibraryPage } from './LibraryPage';
import { TabPage } from './TabPage';
import { ToastContext, type Toast } from './toast';

const TRASH_DAYS = 7;

function route(): string | null {
  return /^#\/tab\/([\w-]+)$/.exec(location.hash)?.[1] ?? null;
}

export function App() {
  const [tabId, setTabId] = useState(route);
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    const on = () => setTabId(route());
    window.addEventListener('hashchange', on);
    void library.purge(Date.now() - TRASH_DAYS * 86_400_000).catch(console.error);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), toast.action ? 9000 : 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const show = useCallback((t: Toast) => setToast(t), []);

  return (
    <ErrorBoundary>
      <ToastContext value={show}>
        {tabId ? <TabPage key={tabId} id={tabId} /> : <LibraryPage />}
        <div className="toast-area" role="status" aria-live="polite">
          {toast && (
            <div className={toast.bad ? 'toast bad' : 'toast'}>
              <span>{toast.text}</span>
              {toast.action && (
                <button
                  type="button"
                  onClick={() => {
                    toast.action!.run();
                    setToast(null);
                  }}
                >
                  {toast.action.label}
                </button>
              )}
            </div>
          )}
        </div>
      </ToastContext>
    </ErrorBoundary>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="crash">
        <h1>Tab-y stopped working</h1>
        <p>Your saved tabs are still in this browser. Reload to carry on.</p>
        <button type="button" className="primary" onClick={() => location.reload()}>
          Reload
        </button>
        <pre>{this.state.error.message}</pre>
      </main>
    );
  }
}
