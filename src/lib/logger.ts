import { invoke } from '@tauri-apps/api/core';

type LogLevel = 'INFO' | 'WARN' | 'ERROR' | 'DEBUG';

interface LogEntry {
  level: LogLevel;
  message: string;
}

const queue: LogEntry[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let installed = false;

function nativeAvailable(): boolean {
  return typeof window !== 'undefined' && !!(window as any).__TAURI_INTERNALS__;
}

function stringifyValue(value: unknown): string {
  if (value instanceof Error) {
    const stack = value.stack ? ` | ${value.stack.split('\n').slice(0, 5).join(' <- ')}` : '';
    return `${value.name}: ${value.message}${stack}`;
  }
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || value == null) return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function flush(): void {
  flushTimer = null;
  if (!queue.length || !nativeAvailable()) return;
  const entries = queue.splice(0, queue.length);
  void invoke('log_frontend', { entries }).catch(() => {
    /* logging must never break the app */
  });
}

function enqueue(level: LogLevel, category: string, message: string): void {
  if (!nativeAvailable()) return;
  const line = `[${category}] ${message}`;
  queue.push({ level, message: line.length > 4000 ? `${line.slice(0, 4000)}…` : line });
  if (queue.length >= 25) {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    flush();
    return;
  }
  if (!flushTimer) {
    flushTimer = setTimeout(flush, 250);
  }
}

export function logInfo(category: string, message: string): void {
  enqueue('INFO', category, message);
}

export function logWarn(category: string, message: string): void {
  enqueue('WARN', category, message);
}

export function logError(category: string, error: unknown, context = ''): void {
  const detail = error === undefined || error === null ? '' : stringifyValue(error);
  enqueue('ERROR', category, context ? `${context}: ${detail}` : detail);
}

export function installErrorLogging(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  window.addEventListener('error', (event) => {
    const error = (event as ErrorEvent).error;
    const where = (event as ErrorEvent).filename
      ? ` @ ${(event as ErrorEvent).filename}:${(event as ErrorEvent).lineno}:${(event as ErrorEvent).colno}`
      : '';
    const message = (event as ErrorEvent).message || (error instanceof Error ? error.message : '');
    if (!message && !error) return;
    logError('window', error ?? message, `uncaught error${where}`);
  });

  window.addEventListener('unhandledrejection', (event) => {
    logError('promise', (event as PromiseRejectionEvent).reason, 'unhandled rejection');
  });

  const originalError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    logError('console', args.map(stringifyValue).join(' '));
    originalError(...args);
  };

  logInfo('app', 'frontend booting');
  window.addEventListener('beforeunload', () => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    flush();
  });
}
