import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { PiInfo, SessionInfo } from './types';

type Pending = {
  resolve: (value: any) => void;
  reject: (reason: any) => void;
  timer: ReturnType<typeof setTimeout>;
};

const RPC_TIMEOUT_MS = 90_000;

let nextId = 1;
let wired = false;
/** Keys are `${tab}:${requestId}` so every tab has its own independent RPC stream. */
const pending = new Map<string, Pending>();

// Tab context: explicit parameter wins, then the tab currently loaded by withTab(),
// then the UI's active tab (registered by session.ts).
let contextTab: string | null = null;
let activeProvider: () => string = () => '';
export function setActiveTabProvider(fn: () => string) {
  activeProvider = fn;
}
export function setPiContextTab(tab: string | null) {
  contextTab = tab;
}
function resolveTab(explicit?: string): string {
  return explicit ?? contextTab ?? activeProvider() ?? '';
}

let eventHandler: ((tab: string, ev: any) => void) | null = null;
let stderrHandler: ((tab: string, line: string) => void) | null = null;
let exitHandler: ((tab: string) => void) | null = null;

export function setPiHandlers(handlers: {
  event?: (tab: string, ev: any) => void;
  stderr?: (tab: string, line: string) => void;
  exit?: (tab: string) => void;
}) {
  if (handlers.event) eventHandler = handlers.event;
  if (handlers.stderr) stderrHandler = handlers.stderr;
  if (handlers.exit) exitHandler = handlers.exit;
}

export async function wireEvents() {
  if (wired) return;

  await listen<any>('pi://event', (e) => {
    const wrapper = e.payload ?? {};
    const tab = typeof wrapper.tab === 'string' ? wrapper.tab : '';
    const payload = wrapper.event;
    if (payload && payload.type === 'response' && typeof payload.id === 'string') {
      const key = `${tab}:${payload.id}`;
      const p = pending.get(key);
      if (p) {
        clearTimeout(p.timer);
        pending.delete(key);
        if (payload.success) p.resolve(payload.data);
        else p.reject(new Error(payload.error || 'Command failed'));
        return;
      }
    }
    eventHandler?.(tab, payload);
  });

  await listen<any>('pi://stderr', (e) => {
    const p = e.payload ?? {};
    const tab = typeof p.tab === 'string' ? p.tab : '';
    stderrHandler?.(tab, String(p.line ?? ''));
  });

  await listen<any>('pi://exit', (e) => {
    const p = e.payload ?? {};
    const tab = typeof p.tab === 'string' ? p.tab : '';
    rejectAll(tab, 'pi process exited');
    exitHandler?.(tab);
  });

  // Only latch once every listener is registered, so a failed registration can be retried.
  wired = true;
}

function rejectAll(tab: string, reason: string) {
  const prefix = `${tab}:`;
  for (const [key, p] of pending) {
    if (!key.startsWith(prefix)) continue;
    clearTimeout(p.timer);
    p.reject(new Error(reason));
    pending.delete(key);
  }
}

/** Send a JSON-RPC command to a tab's pi process and resolve with the response's `data`. */
export function rpc<T = any>(command: Record<string, any>, tab?: string, timeoutMs: number = RPC_TIMEOUT_MS): Promise<T> {
  const target = resolveTab(tab);
  const id = `c${nextId++}`;
  const key = `${target}:${id}`;
  const cmd = { ...command, id };
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      if (!pending.has(key)) return;
      pending.delete(key);
      reject(new Error('Timed out waiting for pi to respond'));
    }, timeoutMs);
    pending.set(key, { resolve, reject, timer });
    invoke('send_pi', { tab: target, command: cmd }).catch((e) => {
      const p = pending.get(key);
      if (p) clearTimeout(p.timer);
      pending.delete(key);
      reject(e instanceof Error ? e : new Error(String(e)));
    });
  });
}

/** Fire-and-forget record with no correlation id (extension UI responses). */
export async function sendRaw(command: Record<string, any>, tab?: string) {
  await invoke('send_pi', { tab: resolveTab(tab), command });
}

export async function startPi(tab: string, cwd: string, sessionPath?: string | null) {
  rejectAll(tab, 'restarting pi');
  await invoke('start_pi', { tab, cwd, sessionPath: sessionPath ?? null });
}

export async function stopPi(tab: string) {
  rejectAll(tab, 'stopping pi');
  await invoke('stop_pi', { tab });
}

export function getPiInfo(): Promise<PiInfo> {
  return invoke<PiInfo>('get_pi_info');
}

export function listSessions(): Promise<SessionInfo[]> {
  return invoke<SessionInfo[]>('list_sessions');
}

export function deleteSession(path: string): Promise<void> {
  return invoke('delete_session', { path });
}

export function renameSessionFile(path: string, name: string): Promise<void> {
  return invoke('rename_session', { path, name });
}

export function openUrl(url: string): Promise<void> {
  return invoke('open_url', { url });
}

export function openPiLogin(): Promise<void> {
  return invoke('open_pi_login');
}

export function getAppVersion(): Promise<string> {
  return invoke<string>('get_app_version');
}

export interface SavedAttachment {
  name: string;
  path: string;
  size: number;
}

export interface ClipboardFileInfo {
  path: string;
  name: string;
  isDir: boolean;
  size: number;
}

export function saveAttachment(name: string, dataBase64: string): Promise<SavedAttachment> {
  return invoke<SavedAttachment>('save_attachment', { name, dataBase64 });
}

export function saveAttachmentFromPath(path: string): Promise<SavedAttachment> {
  return invoke<SavedAttachment>('save_attachment_from_path', { path });
}

export function listClipboardFiles(): Promise<ClipboardFileInfo[]> {
  return invoke<ClipboardFileInfo[]>('list_clipboard_files');
}

export function readClipboardText(): Promise<string | null> {
  return invoke<string | null>('read_clipboard_text');
}

export function removeAttachment(path: string): Promise<void> {
  return invoke('remove_attachment', { path });
}

export interface LogInfo {
  path: string;
  dir: string;
  size: number;
}

export function getLogInfo(): Promise<LogInfo> {
  return invoke<LogInfo>('get_log_info');
}

export function readRecentLogs(maxBytes?: number): Promise<string> {
  return invoke<string>('read_recent_logs', { maxBytes: maxBytes ?? null });
}

export function openLogsFolder(): Promise<void> {
  return invoke('open_logs_folder');
}
