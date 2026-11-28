import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { ApiError, errorMessage } from '../lib/http.js';

type ToastKind = 'error' | 'success' | 'info';
interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}
interface ToastContextValue {
  show: (message: string, kind?: ToastKind) => void;
  showMany: (messages: readonly string[], kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

function toastDuration(toast: ToastItem) {
  const base = toast.kind === 'error' ? 5_000 : toast.kind === 'success' ? 3_500 : 4_000;
  return Math.min(toast.kind === 'error' ? 9_000 : 6_000, base + Math.max(0, toast.message.length - 56) * 35);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<ToastItem[]>([]);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const nextId = useRef(0);
  const showMany = useCallback((messages: readonly string[], kind: ToastKind = 'info') => {
    const cleanMessages = [...new Set(messages.map((message) => message.trim()).filter(Boolean))];
    if (!cleanMessages.length) return;
    const candidates = cleanMessages.map((message) => ({ id: nextId.current++, kind, message }));
    setQueue((current) => {
      const known = new Set(current.map((toast) => `${toast.kind}\u0000${toast.message}`));
      const additions = candidates.filter(
        (toast) => !known.has(`${toast.kind}\u0000${toast.message}`),
      );
      return additions.length ? [...current, ...additions] : current;
    });
  }, []);
  const show = useCallback(
    (message: string, kind: ToastKind = 'info') => showMany([message], kind),
    [showMany],
  );

  const activeToast = queue[0];
  useEffect(() => {
    if (!activeToast || hovered || focused) return;
    const timer = window.setTimeout(() => {
      setQueue((current) => (current[0]?.id === activeToast.id ? current.slice(1) : current));
    }, toastDuration(activeToast));
    return () => window.clearTimeout(timer);
  }, [activeToast, hovered, focused]);

  const Icon = activeToast?.kind === 'error'
    ? AlertCircle
    : activeToast?.kind === 'success'
      ? CheckCircle2
      : Info;

  return (
    <ToastContext.Provider value={{ show, showMany }}>
      {children}
      <div className="toast-viewport" aria-label="Notifications">
        {activeToast && (
          <div
            key={activeToast.id}
            className={`app-toast ${activeToast.kind}`}
            role={activeToast.kind === 'error' ? 'alert' : 'status'}
            aria-atomic="true"
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            onFocusCapture={() => setFocused(true)}
            onBlurCapture={(event) => {
              if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))
                setFocused(false);
            }}
          >
            <Icon className="app-toast-icon" size={19} aria-hidden="true" />
            <p>{activeToast.message}</p>
            {queue.length > 1 && (
              <span className="toast-queue-count" aria-label={`${queue.length - 1} more notifications`}>
                +{queue.length - 1}
              </span>
            )}
            <button
              className="toast-dismiss"
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setQueue((current) => current.slice(1))}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside ToastProvider.');
  return context;
}

/** Returns backend and field errors in order, removing messages repeated inside a longer one. */
export function failureToastMessages(failure: unknown): string[] {
  const message = errorMessage(failure).trim();
  const fieldMessages = failure instanceof ApiError ? Object.values(failure.fields ?? {}) : [];
  const messages = [...new Set([message, ...fieldMessages].map((value) => value.trim()).filter(Boolean))];
  return messages.filter(
    (candidate) =>
      !messages.some(
        (other) => other.length > candidate.length && other.toLocaleLowerCase().includes(candidate.toLocaleLowerCase()),
      ),
  );
}

export function backendSuccessMessage(response: unknown, fallback: string): string {
  if (response && typeof response === 'object' && 'message' in response) {
    const message = (response as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return message.trim();
  }
  return fallback;
}
