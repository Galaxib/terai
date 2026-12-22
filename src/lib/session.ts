import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { app } from './state.svelte';
import * as pi from './pi';
import { BUILTINS } from './commands';
import { copyText } from './clipboard';
import { logError, logInfo } from './logger';
import { DEFAULT_THEME, THEMES, themeById } from './themeMeta';
import type {
  AssistantMessage,
  CommandInfo,
  ExtensionUIRequest,
  ImageContent,
  ModelInfo,
  PiMessage,
  PiStateResponse,
  PickerState,
  PromptFileRef,
  SessionInfo,
  SessionStats,
  StoredSettings,
  TextPromptRequest,
} from './types';

let initialized = false;
let sessionsSeq = 0;
let tabSeq = 0;
let ctxTabId = '';
/** User-paced dialogs (rewind restore prompt) may stay open far longer than RPC commands. */
const REWIND_RPC_TIMEOUT_MS = 24 * 60 * 60 * 1000;
/** Compaction summarizes the whole context (often 200k+ tokens) on the provider, which can take minutes. */
const COMPACT_RPC_TIMEOUT_MS = 15 * 60 * 1000;
/** Draft tool-call arguments per content block (stored per tab on AppState, swapped with the snapshot). */

// TypeScript helper: the AppState fields used by the tab snapshot include the counters
// declared in state.svelte.ts (app.draftToolArgs / app.sessionEpoch / app.statsSeq / app.levelsSeq).

function errMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === 'string') return e;
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}

export function fmtNum(n: number | null | undefined): string {
  if (typeof n !== 'number' || !isFinite(n)) return '—';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1000).toFixed(0)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
}

/* ------------------------------------------------------------------ */
/* multi-session tabs                                                  */
/* Each tab owns its own pi process (Rust) and its own UI state. The   */
/* active tab's state lives in the reactive app fields; background     */
/* tabs are stored as snapshots and swapped in synchronously while an  */
/* event/response for that tab is processed.                           */
/* ------------------------------------------------------------------ */

type TabSnapshot = Record<string, any>;
const TAB_FIELDS = [
  'connected', 'connecting', 'connectionError', 'stderrLines', 'model', 'models', 'thinkingLevel',
  'thinkingLevels', 'sessionId', 'sessionFile', 'sessionName', 'isStreaming', 'isCompacting',
  'messagesHidden', 'queue', 'retryNote', 'messages', 'draft', 'toolExec', 'notes', 'commands', 'stats',
  'pendingUI', 'composerText', 'loadedAt', 'scrollRev', 'pinBottomRev', 'cwd',
  'draftToolArgs', 'sessionEpoch', 'statsSeq', 'levelsSeq',
] as const;
const snapshots = new Map<string, TabSnapshot>();
pi.setActiveTabProvider(() => app.activeTabId);

function captureSnapshot(): TabSnapshot {
  const snap: TabSnapshot = {};
  for (const key of TAB_FIELDS) snap[key] = (app as any)[key];
  return snap;
}

function applySnapshot(snap: TabSnapshot) {
  for (const key of TAB_FIELDS) (app as any)[key] = snap[key];
}

function defaultSnapshot(): TabSnapshot {
  return {
    connected: false,
    connecting: true,
    connectionError: null,
    stderrLines: [],
    model: null,
    models: [],
    thinkingLevel: 'off',
    thinkingLevels: ['off'],
    sessionId: '',
    sessionFile: '',
    sessionName: '',
    isStreaming: false,
    isCompacting: false,
    messagesHidden: false,
    queue: { steering: [], followUp: [] },
    retryNote: null,
    messages: [],
    draft: null,
    toolExec: {},
    notes: [],
    commands: [],
    stats: null,
    pendingUI: [],
    composerText: '',
    loadedAt: 0,
    scrollRev: 0,
    pinBottomRev: 0,
    cwd: '',
    draftToolArgs: {},
    sessionEpoch: 0,
    statsSeq: 0,
    levelsSeq: 0,
  };
}

/** The tab whose state currently lives in `app`. */
export function curTabId(): string {
  return ctxTabId || app.activeTabId;
}

function syncTabMeta() {
  if (!ctxTabId) return;
  const meta = app.tabs.find((t) => t.id === ctxTabId);
  if (!meta) return;
  const running = app.isStreaming;
  const title = app.sessionTitle || 'New chat';
  const errored = !app.connected && !app.connecting;
  if (meta.running !== running) meta.running = running;
  if (meta.title !== title) meta.title = title;
  if ((meta.errored ?? false) !== errored) meta.errored = errored;
}

/**
 * Run fn with the per-tab fields of `app` pointing at `tab`. Everything happens
 * synchronously and the previous context is restored before returning, so the UI
 * (which renders the active tab) never sees another tab's values.
 */
export function withTab<T>(tab: string, fn: () => T): T {
  if (!tab || tab === ctxTabId) {
    try {
      return fn();
    } finally {
      if (ctxTabId) syncTabMeta();
    }
  }
  if (!snapshots.has(tab)) return fn();
  if (ctxTabId) snapshots.set(ctxTabId, captureSnapshot());
  const prev = ctxTabId;
  applySnapshot(snapshots.get(tab)!);
  ctxTabId = tab;
  pi.setPiContextTab(tab);
  try {
    return fn();
  } finally {
    syncTabMeta();
    snapshots.set(tab, captureSnapshot());
    if (prev && snapshots.has(prev)) applySnapshot(snapshots.get(prev)!);
    ctxTabId = prev;
    pi.setPiContextTab(prev || null);
  }
}

function resetOverlays() {
  app.picker = null;
  app.confirmDialog = null;
  app.textPrompt = null;
  app.lightbox = null;
}

export function switchTab(id: string) {
  if (!app.tabs.some((t) => t.id === id)) return;
  if (id === app.activeTabId && ctxTabId === id) return;
  if (ctxTabId && snapshots.has(ctxTabId)) snapshots.set(ctxTabId, captureSnapshot());
  const snap = snapshots.get(id);
  if (!snap) return;
  resetOverlays();
  ctxTabId = id;
  app.activeTabId = id;
  applySnapshot(snap);
  pi.setPiContextTab(id);
  app.focusComposer();
}

export function closeTab(id: string, alreadyStopped = false) {
  if (!alreadyStopped) void pi.stopPi(id).catch(() => {});
  const idx = app.tabs.findIndex((t) => t.id === id);
  if (idx < 0) return;
  const wasActive = app.activeTabId === id;
  snapshots.delete(id);
  app.tabs = app.tabs.filter((t) => t.id !== id);
  if (!wasActive) return;
  if (ctxTabId === id) {
    ctxTabId = '';
    pi.setPiContextTab(null);
  }
  const next = app.tabs[Math.min(idx, app.tabs.length - 1)];
  if (next) {
    const snap = snapshots.get(next.id);
    ctxTabId = next.id;
    app.activeTabId = next.id;
    if (snap) applySnapshot(snap);
    pi.setPiContextTab(next.id);
    resetOverlays();
    app.focusComposer();
  } else {
    app.activeTabId = '';
    void createNewTab({ cwd: app.workspace, activate: true });
  }
}

export function findTabForSession(path: string): string | null {
  for (const t of app.tabs) {
    if (t.id === ctxTabId) {
      if (app.sessionFile === path) return t.id;
    } else if (snapshots.get(t.id)?.sessionFile === path) {
      return t.id;
    }
  }
  return null;
}

export async function createNewTab(
  opts: { sessionPath?: string | null; cwd?: string; activate?: boolean } = {},
): Promise<string> {
  const id = `tab${++tabSeq}`;
  const cwd = opts.cwd || app.workspace || '';
  const snap = defaultSnapshot();
  snap.cwd = cwd;
  snapshots.set(id, snap);
  app.tabs = [...app.tabs, { id, title: 'New chat', running: false, errored: false }];
  if (opts.activate !== false) {
    if (ctxTabId && snapshots.has(ctxTabId)) snapshots.set(ctxTabId, captureSnapshot());
    resetOverlays();
    ctxTabId = id;
    app.activeTabId = id;
    applySnapshot(snap);
    pi.setPiContextTab(id);
    app.focusComposer();
  }
  try {
    await pi.startPi(id, cwd, opts.sessionPath ?? null);
  } catch (e) {
    logError('pi', e, `start failed tab=${id}`);
    withTab(id, () => {
      app.connecting = false;
      app.connected = false;
      app.connectionError = `Could not start pi: ${errMessage(e)}`;
    });
    return id;
  }
  await reloadSessionFor(id);
  return id;
}

/* ------------------------------------------------------------------ */
/* local settings                                                      */
/* ------------------------------------------------------------------ */

export function hydrateLocalState() {
  try {
    const raw = localStorage.getItem('terai.settings');
    if (raw) {
      const s = JSON.parse(raw);
      app.settings = {
        assistantName: typeof s.assistantName === 'string' && s.assistantName.trim() ? s.assistantName : 'TerAI',
        avatarDataUrl: typeof s.avatarDataUrl === 'string' ? s.avatarDataUrl : null,
        userName: typeof s.userName === 'string' && s.userName.trim() ? s.userName : 'You',
        userAvatarDataUrl: typeof s.userAvatarDataUrl === 'string' ? s.userAvatarDataUrl : null,
        userStatus: typeof s.userStatus === 'string' ? s.userStatus : '',
        theme: typeof s.theme === 'string' && THEMES.some((t) => t.id === s.theme) ? s.theme : DEFAULT_THEME,
        glass: typeof s.glass === 'boolean' ? s.glass : false,
        reduceMotion: typeof s.reduceMotion === 'boolean' ? s.reduceMotion : null,
        workspace: typeof s.workspace === 'string' ? s.workspace : '',
      };
    }
  } catch {
    /* ignore corrupt settings */
  }
  try {
    const ws = localStorage.getItem('terai.workspace') || app.settings.workspace || '';
    app.workspace = ws;
    app.settings = { ...app.settings, workspace: ws };
    app.sidebarCollapsed = localStorage.getItem('terai.sidebarCollapsed') === '1';
  } catch {
    /* ignore */
  }
  try {
    const rawArchived = localStorage.getItem('terai.archived');
    const parsed = rawArchived ? JSON.parse(rawArchived) : [];
    app.archived = Array.isArray(parsed) ? parsed.filter((p) => typeof p === 'string') : [];
  } catch {
    app.archived = [];
  }
}

export function persistArchived() {
  try {
    localStorage.setItem('terai.archived', JSON.stringify(app.archived));
  } catch {
    /* ignore */
  }
}

export function persistSettings(): boolean {
  try {
    localStorage.setItem('terai.settings', JSON.stringify(app.settings));
    return true;
  } catch {
    return false;
  }
}

export function applySettings(next: Partial<StoredSettings>): boolean {
  const merged: StoredSettings = { ...app.settings, ...next };
  if (!merged.assistantName?.trim()) merged.assistantName = 'TerAI';
  if (!merged.userName?.trim()) merged.userName = 'You';
  merged.userStatus = (merged.userStatus || '').trim();
  merged.theme = themeById(merged.theme).id;
  merged.glass = !!merged.glass;
  app.settings = merged;
  if (merged.workspace) {
    app.workspace = merged.workspace;
    try {
      localStorage.setItem('terai.workspace', merged.workspace);
    } catch {
      /* ignore */
    }
  }
  return persistSettings();
}

export function toggleSidebar() {
  app.sidebarCollapsed = !app.sidebarCollapsed;
  try {
    localStorage.setItem('terai.sidebarCollapsed', app.sidebarCollapsed ? '1' : '0');
  } catch {
    /* ignore */
  }
}

export function openPicker(p: PickerState) {
  app.picker = p;
}

export function closePicker() {
  app.picker = null;
}

export function toggleMessagesHidden() {
  app.messagesHidden = !app.messagesHidden;
}

export async function signInToPi() {
  try {
    await pi.openPiLogin();
    app.toast('Sign-in opened in a terminal window — finish there, then press Refresh.');
  } catch (e) {
    app.addNote({ text: `Could not open sign-in: ${errMessage(e)}`, tone: 'error' });
  }
}

export function openTextPrompt(req: TextPromptRequest) {
  app.textPrompt = req;
}

export function closeTextPrompt() {
  app.textPrompt = null;
}

/* ------------------------------------------------------------------ */
/* pi lifecycle                                                        */
/* ------------------------------------------------------------------ */

export async function initApp() {
  if (initialized) return;
  initialized = true;
  logInfo('app', 'initApp started');

  hydrateLocalState();
  await pi.wireEvents();
  pi.setPiHandlers({
    event: (tab, ev) => {
      if (snapshots.has(tab)) withTab(tab, () => handlePiEvent(ev));
    },
    stderr: (tab, line) => {
      if (snapshots.has(tab)) withTab(tab, () => handleStderr(line));
    },
    exit: (tab) => {
      if (snapshots.has(tab)) withTab(tab, () => handleExit());
    },
  });

  try {
    const info = await pi.getPiInfo();
    app.home = info.home;
    app.piFound = info.pi_found;
    if (!app.workspace) {
      app.workspace = info.home;
      app.settings = { ...app.settings, workspace: info.home };
    }
  } catch {
    /* Rust side unavailable */
  }

  await createNewTab({ cwd: app.workspace, activate: true });
  app.focusComposer();
}

export async function startFresh(tabOverride?: string): Promise<boolean> {
  const tab = tabOverride || curTabId();
  if (!tab) return false;
  withTab(tab, () => {
    app.connecting = true;
    app.connectionError = null;
    app.connected = false;
  });
  try {
    await pi.startPi(tab, app.workspace, null);
  } catch (e) {
    logError('pi', e, `startFresh failed tab=${tab}`);
    withTab(tab, () => {
      app.connecting = false;
      app.connectionError = 'Could not start pi: ' + errMessage(e);
    });
    return false;
  }
  await reloadSessionFor(tab);
  let ok = false;
  withTab(tab, () => {
    ok = app.connected;
    if (ok) app.cwd = app.workspace;
  });
  return ok;
}

export async function reconnect() {
  const tab = curTabId();
  if (!tab) return;
  withTab(tab, () => {
    app.connecting = true;
    app.connectionError = null;
  });
  const sessionPath = withTab(tab, () => app.sessionFile || null);
  try {
    await pi.startPi(tab, app.workspace, sessionPath);
  } catch (e) {
    logError('pi', e, `reconnect failed tab=${tab}`);
    withTab(tab, () => {
      app.connecting = false;
      app.connectionError = 'Could not start pi: ' + errMessage(e);
    });
    return;
  }
  await reloadSessionFor(tab);
}
function applyState(state: PiStateResponse | null | undefined) {
  if (!state) return;
  if (state.model) app.model = state.model;
  if (state.thinkingLevel) app.thinkingLevel = state.thinkingLevel;
  app.sessionId = state.sessionId || '';
  app.sessionFile = state.sessionFile || '';
  app.sessionName = state.sessionName || '';
  app.isCompacting = !!state.isCompacting;
  if (typeof state.isStreaming === 'boolean') app.isStreaming = state.isStreaming;
}

export async function refreshSessions() {
  const seq = ++sessionsSeq;
  try {
    const sessions = await pi.listSessions();
    if (seq !== sessionsSeq) return;
    app.sessions = sessions;
    // drop archived entries whose session file no longer exists
    const before = app.archived.length;
    const valid = app.archived.filter((p) => app.sessions.some((s) => s.path === p));
    if (valid.length !== before) {
      app.archived = valid;
      persistArchived();
    }
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ */
/* session archive / delete                                            */
/* ------------------------------------------------------------------ */

function sessionLabel(s: SessionInfo): string {
  return s.name?.trim() || s.first_user?.trim() || 'this conversation';
}

export async function archiveSession(s: SessionInfo) {
  if (s.path !== app.sessionFile) {
    if (!app.archived.includes(s.path)) {
      app.archived = [...app.archived, s.path];
      persistArchived();
    }
    app.toast('Conversation archived');
    return;
  }
  if (app.isStreaming) {
    app.addNote({ text: 'Finish the current reply before archiving this conversation.' });
    return;
  }
  // Archive the active conversation only after pi has switched away from it,
  // so a cancelled/failed new_session leaves the sidebar untouched.
  try {
    const res = await pi.rpc<{ cancelled?: boolean }>({ type: 'new_session' });
    if (res?.cancelled) {
      app.addNote({ text: 'Archiving was cancelled by an extension.' });
      return;
    }
    if (!app.archived.includes(s.path)) {
      app.archived = [...app.archived, s.path];
      persistArchived();
    }
    await reloadSession();
  } catch (e) {
    app.addNote({ text: `Could not archive conversation: ${errMessage(e)}`, tone: 'error' });
  }
}

export function unarchiveSession(s: SessionInfo) {
  if (!app.archived.includes(s.path)) return;
  app.archived = app.archived.filter((p) => p !== s.path);
  persistArchived();
  app.toast('Conversation restored');
}

export function closeConfirmDialog() {
  app.confirmDialog = null;
}

export function requestDeleteSession(s: SessionInfo) {
  if (s.path === app.sessionFile && app.isStreaming) {
    app.addNote({ text: 'Finish the current reply before deleting this conversation.' });
    return;
  }
  const label = sessionLabel(s);
  app.confirmDialog = {
    title: 'Delete conversation',
    message: `Delete “${label}”? This permanently removes the conversation from pi and cannot be undone.`,
    confirmLabel: 'Delete',
    danger: true,
    icon: 'trash',
    onConfirm: () => {
      void performDeleteSession(s);
    },
  };
}

async function performDeleteSession(s: SessionInfo) {
  try {
    // If the conversation is open in a tab, stop that tab's pi process and close the tab first.
    const tab = findTabForSession(s.path);
    if (tab) {
      await pi.stopPi(tab).catch(() => {});
      closeTab(tab, true);
    }
    await pi.deleteSession(s.path);
    if (app.archived.includes(s.path)) {
      app.archived = app.archived.filter((p) => p !== s.path);
      persistArchived();
    }
    await refreshSessions();
    app.toast('Conversation deleted');
  } catch (e) {
    app.addNote({ text: 'Could not delete conversation: ' + errMessage(e), tone: 'error' });
  }
}
async function refreshThinkingLevels(tab: string = curTabId()) {
  const epoch = withTab(tab, () => app.sessionEpoch);
  const seq = withTab(tab, () => ++app.levelsSeq);
  try {
    const levels = await pi.rpc<{ levels: string[] }>({ type: 'get_available_thinking_levels' }, tab);
    withTab(tab, () => {
      if (epoch !== app.sessionEpoch || seq !== app.levelsSeq) return;
      if (levels?.levels?.length) app.thinkingLevels = levels.levels;
    });
  } catch {
    /* ignore */
  }
}

/** Refresh only session stats (context usage, tokens, cost); ignores stale responses. */
async function refreshStats(tab: string = curTabId()) {
  const epoch = withTab(tab, () => app.sessionEpoch);
  const seq = withTab(tab, () => ++app.statsSeq);
  try {
    const stats = await pi.rpc<SessionStats>({ type: 'get_session_stats' }, tab);
    withTab(tab, () => {
      if (epoch !== app.sessionEpoch || seq !== app.statsSeq) return;
      app.stats = stats ?? null;
    });
  } catch {
    /* ignore */
  }
}

/** True while pi is connected but has no usable authenticated provider/model yet. */
export function needsPiSignIn(): boolean {
  return (
    app.connected &&
    !app.connectionError &&
    (app.models.length === 0 ||
      !app.model ||
      app.model.provider === 'unknown' ||
      app.model.id === 'unknown')
  );
}

async function refreshAfterSettle(tab: string = curTabId()) {
  const epoch = withTab(tab, () => app.sessionEpoch);
  const seq = withTab(tab, () => ++app.statsSeq);
  let state: PiStateResponse | null = null;
  let stats: SessionStats | null = null;
  try {
    const res = await Promise.all([
      pi.rpc<PiStateResponse>({ type: 'get_state' }, tab),
      pi.rpc<SessionStats>({ type: 'get_session_stats' }, tab),
    ]);
    state = res[0];
    stats = res[1];
  } catch {
    return;
  }
  let stale = false;
  withTab(tab, () => {
    if (epoch !== app.sessionEpoch || seq !== app.statsSeq) { stale = true; return; }
    if (state) applyState(state);
    app.stats = stats ?? null;
  });
  if (stale) return;
  await refreshSessions();
}

export async function reloadSessionFor(tab: string): Promise<void> {
  if (!snapshots.has(tab)) return;
  withTab(tab, () => {
    app.sessionEpoch++;
    app.statsSeq++;
    app.messages = [];
    app.draft = null;
    app.toolExec = {};
    app.notes = [];
    app.queue = { steering: [], followUp: [] };
    app.retryNote = null;
    app.messagesHidden = false;
    app.pendingUI = [];
    app.stats = null;
    app.loadedAt = Date.now();
    app.draftToolArgs = {};
  });
  const epoch = withTab(tab, () => app.sessionEpoch);
  try {
    const [state, models, levels, commands, messages, stats] = await Promise.all([
      pi.rpc<PiStateResponse>({ type: 'get_state' }, tab),
      pi.rpc<{ models: ModelInfo[] }>({ type: 'get_available_models' }, tab),
      pi.rpc<{ levels: string[] }>({ type: 'get_available_thinking_levels' }, tab),
      pi.rpc<{ commands: CommandInfo[] }>({ type: 'get_commands' }, tab),
      pi.rpc<{ messages: PiMessage[] }>({ type: 'get_messages' }, tab),
      pi.rpc<SessionStats>({ type: 'get_session_stats' }, tab),
    ]);
    let stale = false;
    withTab(tab, () => {
      if (epoch !== app.sessionEpoch) { stale = true; return; }
      applyState(state);
      app.models = models?.models ?? [];
      app.thinkingLevels = levels?.levels ?? ['off'];
      app.commands = commands?.commands ?? [];
      app.messages = (messages?.messages ?? []).filter((m) => m.role !== 'system');
      app.stats = stats ?? null;
      app.connected = true;
      app.connecting = false;
      app.connectionError = null;
      app.pinBottom();
    });
    if (stale) return;
    await refreshSessions();
  } catch (e) {
    logError('session', e, `reload failed tab=${tab}`);
    withTab(tab, () => {
      if (epoch !== app.sessionEpoch) return;
      app.connected = false;
      app.connecting = false;
      app.connectionError = 'Could not initialise pi: ' + errMessage(e);
    });
  }
}

export async function reloadSession() {
  await reloadSessionFor(curTabId());
}
function handleStderr(line: string) {
  const s = String(line ?? '').trim();
  if (!s) return;
  app.stderrLines = [...app.stderrLines.slice(-39), s];
}

function handleExit() {
  if (app.connecting) return; // expected during restarts
  app.sessionEpoch++;
  app.statsSeq++;
  app.connected = false;
  app.isStreaming = false;
  app.isCompacting = false;
  app.draft = null;
  app.pendingUI = [];
  app.stats = null;
  app.messagesHidden = false; // always surface the connection error
  app.retryNote = null;
  app.queue = { steering: [], followUp: [] };
  app.toolExec = {};
  const tail = app.stderrLines.slice(-2).join(' · ');
  app.connectionError = tail ? `The pi process stopped unexpectedly: ${tail}` : 'The pi process stopped unexpectedly.';
  logError('pi', tail || 'process exited', 'pi process stopped unexpectedly');
}

/* ------------------------------------------------------------------ */
/* event handling                                                      */
/* ------------------------------------------------------------------ */

function applyDelta(draft: AssistantMessage, ev: any) {
  const idx = typeof ev.contentIndex === 'number' ? ev.contentIndex : 0;
  const content = draft.content;

  switch (ev.type) {
    case 'text_start':
      content[idx] = { type: 'text', text: '' };
      break;
    case 'text_delta': {
      const b = content[idx];
      if (b && b.type === 'text') b.text += ev.delta ?? '';
      else content[idx] = { type: 'text', text: ev.delta ?? '' };
      break;
    }
    case 'text_end': {
      const b = content[idx];
      const t = typeof ev.content === 'string' ? ev.content : b && b.type === 'text' ? b.text : '';
      content[idx] = { type: 'text', text: t };
      break;
    }
    case 'thinking_start':
      content[idx] = { type: 'thinking', thinking: '' };
      break;
    case 'thinking_delta': {
      const b = content[idx];
      if (b && b.type === 'thinking') b.thinking += ev.delta ?? '';
      else content[idx] = { type: 'thinking', thinking: ev.delta ?? '' };
      break;
    }
    case 'thinking_end': {
      const b = content[idx];
      const t = typeof ev.content === 'string' ? ev.content : b && b.type === 'thinking' ? b.thinking : '';
      content[idx] = { type: 'thinking', thinking: t };
      break;
    }
    case 'toolcall_start':
      content[idx] = { type: 'toolCall', id: ev.id, name: ev.toolName, arguments: {} };
      app.draftToolArgs[idx] = '';
      break;
    case 'toolcall_delta':
      app.draftToolArgs[idx] = (app.draftToolArgs[idx] ?? '') + (ev.delta ?? '');
      break;
    case 'toolcall_end':
      if (ev.toolCall) content[idx] = ev.toolCall;
      break;
    default:
      break;
  }
}

function pushMessage(msg: any) {
  if (!msg || msg.role === 'system') return;
  app.messages = [...app.messages, msg];
}

function handleMessageEnd(msg: any) {
  if (!msg) return;
  if (msg.role === 'system') return;

  if (msg.role === 'assistant') {
    if (msg.stopReason === 'error') {
      logError(
        'assistant',
        msg.errorMessage || 'assistant request failed',
        `provider=${msg.provider ?? '?'} model=${msg.model ?? '?'}`,
      );
    }
    app.draft = null;
    app.draftToolArgs = {};
    pushMessage(msg);
    return;
  }

  if (msg.role === 'toolResult') {
    const exists = (app.messages as any[]).some((m) => m.role === 'toolResult' && m.toolCallId === msg.toolCallId);
    if (!exists) pushMessage(msg);
    return;
  }

  pushMessage(msg);
}

function handleExtensionUI(ev: any) {
  switch (ev.method) {
    case 'select':
    case 'confirm':
    case 'input':
    case 'editor':
      app.pendingUI = [
        ...app.pendingUI,
        {
          id: ev.id,
          type: ev.type,
          method: ev.method,
          title: ev.title,
          message: ev.message,
          options: Array.isArray(ev.options) ? ev.options : undefined,
          placeholder: ev.placeholder,
          prefill: ev.prefill,
          timeout: ev.timeout,
        },
      ];
      // pi auto-resolves timed-out dialogs; remove the stale modal too.
      if (typeof ev.timeout === 'number' && ev.timeout > 0) {
        const reqId = ev.id;
        const tab = curTabId();
        setTimeout(() => {
          withTab(tab, () => {
            app.pendingUI = app.pendingUI.filter((r) => r.id !== reqId);
          });
        }, ev.timeout + 80);
      }
      break;
    case 'notify':
      app.toast(ev.message || '');
      break;
    case 'set_editor_text':
      if (typeof ev.text === 'string') {
        app.composerText = ev.text;
        app.focusComposer();
      }
      break;
    default:
      break;
  }
}

export async function respondExtensionUI(req: ExtensionUIRequest, payload: Record<string, any>) {
  app.pendingUI = app.pendingUI.filter((r) => r.id !== req.id);
  try {
    await pi.sendRaw({ type: 'extension_ui_response', id: req.id, ...payload });
  } catch (e) {
    app.addNote({ text: `Could not answer extension prompt: ${errMessage(e)}`, tone: 'error' });
  }
}

function handlePiEvent(ev: any) {
  if (!ev || typeof ev !== 'object') return;
  const tab = curTabId();

  switch (ev.type) {
    case 'agent_start':
      app.isStreaming = true;
      app.retryNote = null;
      break;

    case 'message_start': {
      const msg = ev.message;
      if (msg?.role === 'assistant') {
        app.draftToolArgs = {};
        app.draft = {
          role: 'assistant',
          content: [],
          timestamp: msg.timestamp || Date.now(),
          stopReason: 'pending',
        } as AssistantMessage;
      }
      break;
    }

    case 'message_update':
      if (app.draft && ev.assistantMessageEvent) applyDelta(app.draft, ev.assistantMessageEvent);
      break;

    case 'message_end':
      handleMessageEnd(ev.message);
      break;

    case 'tool_execution_start': {
      const prev = app.toolExec[ev.toolCallId];
      app.toolExec[ev.toolCallId] = {
        ...(prev ?? {}),
        name: ev.toolName,
        args: ev.args,
        status: 'running',
        startedAt: Date.now(),
      };
      break;
    }

    case 'tool_execution_update': {
      const prev = app.toolExec[ev.toolCallId];
      app.toolExec[ev.toolCallId] = {
        ...(prev ?? { startedAt: Date.now() }),
        name: ev.toolName,
        args: ev.args,
        partialResult: ev.partialResult,
        status: 'running',
      };
      break;
    }

    case 'tool_execution_end': {
      const prev = app.toolExec[ev.toolCallId];
      app.toolExec[ev.toolCallId] = {
        ...(prev ?? { startedAt: Date.now() }),
        name: ev.toolName,
        args: ev.args ?? prev?.args,
        status: ev.isError ? 'error' : 'done',
        result: ev.result,
        isError: !!ev.isError,
        durationMs: typeof ev.durationMs === 'number' ? ev.durationMs : undefined,
      };
      break;
    }

    case 'agent_settled':
      app.isStreaming = false;
      app.isCompacting = false;
      app.retryNote = null;
      app.draft = null;
      void refreshAfterSettle(tab);
      break;

    case 'queue_update':
      app.queue = {
        steering: Array.isArray(ev.steering) ? ev.steering : [],
        followUp: Array.isArray(ev.followUp) ? ev.followUp : [],
      };
      break;

    case 'thinking_level_changed':
      if (ev.level) app.thinkingLevel = ev.level;
      void refreshThinkingLevels(tab);
      break;

    case 'session_info_changed':
      app.sessionName = ev.name || '';
      void refreshSessions();
      break;

    case 'compaction_start':
      app.isCompacting = true;
      break;

    case 'compaction_end': {
      app.isCompacting = false;
      // Manual /compact gets its result card from compactContext after the RPC
      // resolves and the compacted messages have been reloaded.
      if (ev.reason !== 'manual') {
        if (ev.result) {
          app.addNote({
            text: 'Context compacted',
            title: 'Context compacted',
            detail: `~${fmtNum(ev.result.tokensBefore)} → ~${fmtNum(ev.result.estimatedTokensAfter)} tokens`,
          });
        } else if (ev.errorMessage) {
          app.addNote({ text: `Auto-compaction failed: ${cleanCompactError(String(ev.errorMessage))}`, tone: 'error' });
        }
      }
      void refreshAfterSettle(tab);
      break;
    }

    case 'auto_retry_start':
      app.retryNote = `Retrying (${ev.attempt ?? 1}/${ev.maxAttempts ?? 3})…`;
      break;

    case 'auto_retry_end':
      app.retryNote = null;
      if (!ev.success && ev.finalError) app.addNote({ text: `Request failed: ${ev.finalError}`, tone: 'error' });
      void refreshStats(tab);
      break;

    case 'extension_ui_request':
      handleExtensionUI(ev);
      break;

    default:
      break;
  }

  app.bumpScroll();
}

/* ------------------------------------------------------------------ */
/* actions                                                             */
/* ------------------------------------------------------------------ */

export function fileSizeLabel(n: number): string {
  if (!isFinite(n) || n < 0) return '';
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

export async function sendMessage(
  rawText: string,
  images: ImageContent[],
  files: PromptFileRef[] = [],
): Promise<boolean> {
  const text = rawText.trim();
  if (!text && images.length === 0 && files.length === 0) return false;

  if (text.startsWith('/') && images.length === 0 && files.length === 0) {
    const m = /^\/([^\s]+)(?:\s+([\s\S]*))?$/.exec(text);
    if (m) {
      const name = m[1].toLowerCase();
      const rest = (m[2] || '').trim();
      if (BUILTINS.some((b) => b.name === name)) {
        await runBuiltin(name, rest);
        return true;
      }
    }
  }

  if (needsPiSignIn()) {
    app.messagesHidden = false;
    app.toast('Sign in to pi first');
    app.addNote({
      text: 'Sign in to pi before sending a message — click “Sign in to pi…” above or run /login, then press Refresh.',
    });
    return false;
  }

  let message = text;
  if (files.length) {
    const lines = files.map((f) => {
      const size = typeof f.size === 'number' ? `, ${fileSizeLabel(f.size)}` : '';
      return `- ${f.path} (${f.name}${size})`;
    });
    const block = `[Attached files — saved on disk; use your tools to read them if relevant:\n${lines.join('\n')}]`;
    message = message ? `${block}\n\n${message}` : block;
  }
  if (!message && images.length === 0) return false;

  // sending always reveals the feed so the user sees their message and the reply
  app.messagesHidden = false;
  const cmd: Record<string, any> = { type: 'prompt', message };
  if (images.length) cmd.images = images;
  // Always supply a queue mode: pi may already be processing even when the UI
  // has not observed it yet (e.g. while a before_agent_start hook is running),
  // and pi rejects prompts without streamingBehavior in that state.
  cmd.streamingBehavior = 'followUp';

  try {
    const res = await pi.rpc<{ disposition?: string }>(cmd);
    // Optimistically mark streaming so session actions cannot race before agent_start.
    if (res?.disposition !== 'handled') app.isStreaming = true;
  } catch (e) {
    app.addNote({ text: `Could not send: ${errMessage(e)}`, tone: 'error' });
    return false;
  }
  void refreshStats();
  app.pinBottom();
  return true;
}

export async function abortRun() {
  try {
    await pi.rpc({ type: 'abort' });
    void refreshStats();
  } catch (e) {
    app.addNote({ text: `Could not stop the reply: ${errMessage(e)}`, tone: 'error' });
  }
}

export async function runBuiltin(name: string, rest: string): Promise<void> {
  const cmd = name.toLowerCase();
  const tab = curTabId();

  if (app.isCompacting && cmd !== 'stop' && cmd !== 'compact') {
    app.addNote({ text: 'Compaction is still in progress — wait for it to finish, or run /stop first.' });
    return;
  }
  if (app.isStreaming && cmd !== 'stop') {
    app.addNote({ text: 'A reply is still in progress — wait for it to finish, or run /stop first.' });
    return;
  }

  try {
    switch (cmd) {
      case 'new':
        await newSession();
        break;
      case 'login':
        await signInToPi();
        break;
      case 'model':
        if (rest) await setModelByQuery(rest);
        else openPicker({ type: 'model' });
        break;
      case 'thinking':
        if (rest) await setThinking(rest);
        else openPicker({ type: 'thinking' });
        break;
      case 'resume':
        openPicker({ type: 'resume' });
        break;
      case 'name':
        if (rest) await renameSession(rest);
        else
          openTextPrompt({
            title: 'Rename conversation',
            label: 'Conversation name',
            value: app.sessionName || app.sessionTitle,
            placeholder: 'e.g. Fix login flow',
            confirmLabel: 'Rename',
            onSubmit: (v) => {
              if (v.trim()) void renameSession(v.trim());
            },
          });
        break;
      case 'compact':
        // Run in the background so the composer clears immediately and the
        // typing indicator / result card show progress while the model works.
        void compactContext(rest);
        break;
      case 'session':
        await showSessionCard();
        break;
      case 'fork':
        await openForkPicker();
        break;
      case 'rewind':
        await openRewindPicker();
        break;
      case 'redo-rewind':
        await redoLastRewind();
        break;
      case 'clone':
        await cloneSession();
        break;
      case 'export':
        if (rest) await doExport(rest);
        else await exportWithDialog();
        break;
      case 'copy':
        await copyLastReply();
        break;
      case 'settings':
        openPicker({ type: 'settings' });
        break;
      case 'help':
        showHelpCard();
        break;
      case 'stop':
        await abortRun();
        break;
      default:
        app.addNote({ text: `Unknown command /${cmd}` });
        break;
    }
  } catch (e) {
    app.addNote({ text: `/${cmd} failed: ${errMessage(e)}`, tone: 'error' });
  }
}

/** Sidebar "New chat" / "/new" / tab-bar "+": opens a fresh session in a new tab. */
export async function newSession() {
  const blank = app.messages.length === 0 && app.notes.length === 0 && !app.isStreaming && !app.sessionFile;
  if (blank && ctxTabId === app.activeTabId) {
    app.focusComposer();
    return;
  }
  const cwd = app.currentCwd || app.workspace || '';
  await createNewTab({ cwd, activate: true });
}

/** Clicking a conversation in the sidebar or /resume opens it in a tab (or focuses its existing tab). */
export async function switchSession(path: string) {
  const existing = findTabForSession(path);
  if (existing) {
    closePicker();
    if (existing !== app.activeTabId) switchTab(existing);
    else app.focusComposer();
    return;
  }
  const info = app.sessions.find((s) => s.path === path);
  closePicker();
  await createNewTab({ sessionPath: path, cwd: info?.cwd || app.workspace || '', activate: true });
}
export async function setModelByQuery(query: string) {
  const q = query.trim().toLowerCase();
  const list = app.models || [];
  let matches = list.filter((m) => `${m.provider}/${m.id}`.toLowerCase() === q);
  if (!matches.length) matches = list.filter((m) => m.id.toLowerCase() === q);
  if (!matches.length) matches = list.filter((m) => m.id.toLowerCase().includes(q) || (m.name || '').toLowerCase().includes(q));
  if (matches.length === 1) {
    await setModel(matches[0]);
    return;
  }
  if (!matches.length) {
    app.addNote({ text: `No model matches "${query}". Try /model to browse.`, tone: 'error' });
    return;
  }
  openPicker({ type: 'model', query });
}

export async function setModel(m: ModelInfo) {
  try {
    const res = await pi.rpc<ModelInfo>({ type: 'set_model', provider: m.provider, modelId: m.id });
    app.model = res && res.id ? res : m;
    closePicker();
    void refreshThinkingLevels();
    void refreshStats();
    app.toast(`Model: ${m.name || m.id}`);
  } catch (e) {
    app.addNote({ text: `Could not switch model: ${errMessage(e)}`, tone: 'error' });
  }
}

export async function setThinking(level: string) {
  const lvl = level.trim().toLowerCase();
  const allowed = app.thinkingLevels?.length ? app.thinkingLevels : ['off'];
  if (!allowed.includes(lvl)) {
    app.addNote({ text: `Thinking level must be one of: ${allowed.join(', ')}`, tone: 'error' });
    return;
  }
  try {
    await pi.rpc({ type: 'set_thinking_level', level: lvl });
    app.thinkingLevel = lvl;
    closePicker();
    app.toast(`Thinking: ${lvl}`);
  } catch (e) {
    app.addNote({ text: `Could not set thinking level: ${errMessage(e)}`, tone: 'error' });
  }
}

export async function renameSession(name: string, tab: string = curTabId()) {
  try {
    await pi.rpc({ type: 'set_session_name', name }, tab);
    withTab(tab, () => {
      app.sessionName = name;
    });
    await refreshSessions();
    app.toast('Conversation renamed');
  } catch (e) {
    app.addNote({ text: `Could not rename conversation: ${errMessage(e)}`, tone: 'error' });
  }
}

/** Rename a conversation from the sidebar menu: RPC if a tab has it open, else edit the file. */
export async function renameSessionTarget(target: SessionInfo, name: string) {
  const clean = name.trim();
  if (!clean) return;
  const tab = findTabForSession(target.path);
  if (tab) {
    await renameSession(clean, tab);
    return;
  }
  try {
    await pi.renameSessionFile(target.path, clean);
    await refreshSessions();
    app.toast('Conversation renamed');
  } catch (e) {
    app.addNote({ text: `Could not rename conversation: ${errMessage(e)}`, tone: 'error' });
  }
}

interface CompactResult {
  summary?: string;
  firstKeptEntryId?: string;
  tokensBefore?: number;
  estimatedTokensAfter?: number;
}

function cleanCompactError(raw: string): string {
  return raw.replace(/^Compaction failed:\s*/i, '').trim();
}

function compactFailure(raw: string): { text: string; tone?: 'error' } {
  const m = cleanCompactError(raw);
  if (/^nothing to compact/i.test(m)) {
    return { text: 'Nothing to compact yet — this conversation is still small enough to fit in context.' };
  }
  if (/^already compacted/i.test(m)) {
    return { text: 'This conversation is already compacted — send a few more messages before compacting again.' };
  }
  if (/cancelled|canceled|aborted/i.test(m)) {
    return { text: 'Compaction cancelled.' };
  }
  return { text: `Could not compact: ${m || 'unknown error'}`, tone: 'error' };
}

async function refreshAfterCompaction(tab: string, epoch: number, res: CompactResult | null): Promise<boolean> {
  try {
    const [state, stats, msgs] = await Promise.all([
      pi.rpc<PiStateResponse>({ type: 'get_state' }, tab),
      pi.rpc<SessionStats>({ type: 'get_session_stats' }, tab),
      pi.rpc<{ messages: PiMessage[] }>({ type: 'get_messages' }, tab),
    ]);
    let stale = false;
    withTab(tab, () => {
      if (epoch !== app.sessionEpoch) {
        stale = true;
        return;
      }
      const list = (msgs?.messages ?? []).filter((m) => m.role !== 'system') as any[];
      if (res && typeof res.estimatedTokensAfter === 'number') {
        for (let i = list.length - 1; i >= 0; i--) {
          if (list[i]?.role === 'compactionSummary') {
            list[i] = { ...list[i], estimatedTokensAfter: res.estimatedTokensAfter };
            break;
          }
        }
      }
      app.messages = list;
      app.draft = null;
      app.toolExec = {};
      app.retryNote = null;
      app.isCompacting = false;
      if (state) applyState(state);
      app.stats = stats ?? null;
      app.pinBottom();
    });
    if (!stale) await refreshSessions();
    return true;
  } catch {
    return false;
  }
}

export async function compactContext(instructions: string) {
  const tab = curTabId();
  if (withTab(tab, () => app.isCompacting)) {
    app.toast('Compaction is already running');
    return;
  }
  const epoch = withTab(tab, () => app.sessionEpoch);
  withTab(tab, () => {
    app.isCompacting = true;
  });
  try {
    const res = await pi.rpc<CompactResult>(
      { type: 'compact', ...(instructions ? { customInstructions: instructions } : {}) },
      tab,
      COMPACT_RPC_TIMEOUT_MS,
    );
    const reloaded = await refreshAfterCompaction(tab, epoch, res);
    if (withTab(tab, () => app.sessionEpoch) !== epoch) return;
    if (!reloaded) {
      withTab(tab, () => {
        app.addNote({
          text: 'Context compacted',
          title: 'Context compacted',
          detail:
            typeof res?.tokensBefore === 'number' && typeof res?.estimatedTokensAfter === 'number'
              ? `~${fmtNum(res.tokensBefore)} → ~${fmtNum(res.estimatedTokensAfter)} tokens`
              : undefined,
        });
      });
    }
    if (typeof res?.tokensBefore === 'number' && typeof res?.estimatedTokensAfter === 'number') {
      const saved = res.tokensBefore > 0 ? Math.round((1 - res.estimatedTokensAfter / res.tokensBefore) * 100) : 0;
      const msg = `Context compacted · ~${fmtNum(res.tokensBefore)} → ~${fmtNum(res.estimatedTokensAfter)} tokens${saved > 0 ? ` (${saved}% smaller)` : ''}`;
      withTab(tab, () => app.toast(msg));
    } else {
      withTab(tab, () => app.toast('Context compacted'));
    }
  } catch (e) {
    const note = compactFailure(errMessage(e));
    withTab(tab, () => app.addNote(note));
  } finally {
    withTab(tab, () => {
      app.isCompacting = false;
    });
  }
}

export async function openForkPicker() {
  try {
    const res = await pi.rpc<{ messages: { entryId: string; text: string }[] }>({ type: 'get_fork_messages' });
    const list = res?.messages ?? [];
    if (!list.length) {
      app.addNote({ text: 'There are no earlier messages to fork from.' });
      return;
    }
    openPicker({ type: 'fork', forkMessages: list });
  } catch (e) {
    app.addNote({ text: `Could not load messages for forking: ${errMessage(e)}`, tone: 'error' });
  }
}

function hasRewindBridge(): boolean {
  return (app.commands ?? []).some((c) => c?.name === 'terai-rewind-to');
}

function userTextFromTreeEntry(entry: any): string {
  if (entry?.type !== 'message' || entry?.message?.role !== 'user') return '';
  const content = entry.message.content;
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  return content
    .filter((p: any) => p && p.type === 'text' && typeof p.text === 'string')
    .map((p: any) => p.text)
    .join('\n')
    .trim();
}

/** User prompts on the active branch, oldest to newest. */
async function getRewindMessages(tab: string): Promise<{ entryId: string; text: string }[]> {
  try {
    const res = await pi.rpc<{ tree?: any[]; leafId?: string | null }>({ type: 'get_tree' }, tab);
    if (res?.tree?.length && res.leafId) {
      const byId = new Map<string, any>();
      const walk = (nodes: any[]) => {
        for (const node of nodes ?? []) {
          const entry = node?.entry;
          if (entry?.id) byId.set(entry.id, entry);
          if (Array.isArray(node?.children)) walk(node.children);
        }
      };
      walk(res.tree);
      const chain: any[] = [];
      const seen = new Set<string>();
      let cur: string | null | undefined = res.leafId;
      while (cur && byId.has(cur) && !seen.has(cur)) {
        seen.add(cur);
        const entry = byId.get(cur);
        chain.push(entry);
        cur = entry.parentId ?? null;
      }
      chain.reverse();
      const list = chain
        .filter((e) => e?.type === 'message' && e?.message?.role === 'user')
        .map((e) => ({ entryId: String(e.id), text: userTextFromTreeEntry(e) }))
        .filter((m) => m.entryId && m.text.length > 0);
      if (list.length) return list;
    }
  } catch {
    /* fall back to fork messages */
  }
  const res = await pi.rpc<{ messages: { entryId: string; text: string }[] }>({ type: 'get_fork_messages' }, tab);
  return (res?.messages ?? [])
    .filter((m) => m?.entryId && typeof m.text === 'string' && m.text.trim().length > 0)
    .map((m) => ({ entryId: m.entryId, text: m.text }));
}

function noteForTab(tab: string, text: string, tone: 'normal' | 'error' = 'normal') {
  if (!snapshots.has(tab)) return;
  withTab(tab, () => app.addNote({ text, tone }));
}

function userMessageText(msg: any): string {
  const content = msg?.content;
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  return content
    .filter((p: any) => p && p.type === 'text' && typeof p.text === 'string')
    .map((p: any) => p.text)
    .join('\n')
    .trim();
}

/** Rewind to before the user message at (or immediately before) a feed message index. */
export async function rewindToMessageAt(messageIndex: number) {
  if (!hasRewindBridge()) {
    app.addNote({ text: 'Rewind is unavailable — the bundled rewind extension did not load.', tone: 'error' });
    return;
  }
  if (app.isStreaming) {
    app.toast('Stop the reply before rewinding');
    return;
  }
  if (app.isCompacting) {
    app.addNote({ text: 'Wait for compaction to finish before rewinding.' });
    return;
  }
  const tab = curTabId();
  const list = withTab(tab, () => app.messages);
  let target: any = null;
  for (let i = Math.min(Math.max(0, messageIndex), list.length - 1); i >= 0; i--) {
    if (list[i]?.role === 'user') {
      target = list[i];
      break;
    }
  }
  if (!target) {
    app.addNote({ text: 'There is no user message to rewind to yet.' });
    return;
  }
  const targetTs = typeof target.timestamp === 'number' ? target.timestamp : 0;
  const targetText = userMessageText(target);
  try {
    const res = await pi.rpc<{ tree?: any[]; leafId?: string | null }>({ type: 'get_tree' }, tab);
    if (curTabId() !== tab) return;
    const byId = new Map<string, any>();
    const walk = (nodes: any[]) => {
      for (const node of nodes ?? []) {
        const entry = node?.entry;
        if (entry?.id) byId.set(entry.id, entry);
        if (Array.isArray(node?.children)) walk(node.children);
      }
    };
    walk(res?.tree ?? []);
    const chain: any[] = [];
    const seen = new Set<string>();
    let cur: string | null | undefined = res?.leafId ?? null;
    while (cur && byId.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      const entry = byId.get(cur);
      chain.push(entry);
      cur = entry.parentId ?? null;
    }
    const pool = chain.length ? chain : [...byId.values()];
    const userEntries = pool.filter((e) => e?.type === 'message' && e?.message?.role === 'user');
    let match = targetTs
      ? userEntries.find((e) => {
          const ts =
            typeof e.message?.timestamp === 'number' ? e.message.timestamp : Date.parse(String(e.timestamp ?? ''));
          return ts === targetTs;
        })
      : undefined;
    if (!match && targetText) {
      match = userEntries.find((e) => userTextFromTreeEntry(e) === targetText);
    }
    if (!match?.id) {
      app.addNote({ text: 'Could not locate that message in the conversation tree to rewind to.' });
      return;
    }
    await rewindToEntry(String(match.id));
  } catch (e) {
    noteForTab(tab, `Could not rewind to this message: ${errMessage(e)}`, 'error');
  }
}

export async function openRewindPicker() {
  if (!hasRewindBridge()) {
    app.addNote({ text: 'Rewind is unavailable — the bundled rewind extension did not load.', tone: 'error' });
    return;
  }
  if (app.isCompacting) {
    app.addNote({ text: 'Wait for compaction to finish before rewinding.' });
    return;
  }
  const tab = curTabId();
  try {
    const list = await getRewindMessages(tab);
    if (curTabId() !== tab) return;
    if (!list.length) {
      app.addNote({ text: 'There are no messages to rewind to yet.' });
      return;
    }
    openPicker({ type: 'rewind', rewindMessages: list });
  } catch (e) {
    noteForTab(tab, `Could not load messages for rewinding: ${errMessage(e)}`, 'error');
  }
}

export async function rewindToEntry(entryId: string) {
  closePicker();
  if (!hasRewindBridge()) {
    app.addNote({ text: 'Rewind is unavailable — the bundled rewind extension did not load.', tone: 'error' });
    return;
  }
  if (app.isCompacting) {
    app.addNote({ text: 'Wait for compaction to finish before rewinding.' });
    return;
  }
  const tab = curTabId();
  try {
    const res = await pi.rpc<{ disposition?: string }>(
      { type: 'prompt', message: `/terai-rewind-to ${entryId}` },
      tab,
      REWIND_RPC_TIMEOUT_MS,
    );
    if (res?.disposition === 'handled') {
      await reloadSessionFor(tab);
      void refreshSessions();
      if (curTabId() === tab) app.focusComposer();
    } else {
      noteForTab(tab, 'Rewind command was not handled by pi.', 'error');
    }
  } catch (e) {
    noteForTab(tab, `Could not rewind: ${errMessage(e)}`, 'error');
  }
}

export async function redoLastRewind() {
  if (!(app.commands ?? []).some((c) => c?.name === 'redo-rewind')) {
    app.addNote({ text: 'Rewind is unavailable — the bundled rewind extension did not load.', tone: 'error' });
    return;
  }
  if (app.isCompacting) {
    app.addNote({ text: 'Wait for compaction to finish before undoing a rewind.' });
    return;
  }
  const tab = curTabId();
  try {
    const res = await pi.rpc<{ disposition?: string }>(
      { type: 'prompt', message: '/redo-rewind' },
      tab,
      REWIND_RPC_TIMEOUT_MS,
    );
    if (res?.disposition === 'handled') {
      await reloadSessionFor(tab);
      void refreshSessions();
      if (curTabId() === tab) app.focusComposer();
    } else {
      noteForTab(tab, 'Undo rewind command was not handled by pi.', 'error');
    }
  } catch (e) {
    noteForTab(tab, `Could not undo rewind: ${errMessage(e)}`, 'error');
  }
}

export async function forkFromEntry(entryId: string) {
  try {
    const res = await pi.rpc<{ text?: string; cancelled?: boolean }>({ type: 'fork', entryId });
    if (res?.cancelled) {
      app.addNote({ text: 'Forking was cancelled by an extension.' });
      return;
    }
    closePicker();
    await reloadSession();
    if (res?.text) {
      app.composerText = res.text;
      app.focusComposer();
    }
    app.toast('Forked into a new conversation');
  } catch (e) {
    app.addNote({ text: `Could not fork conversation: ${errMessage(e)}`, tone: 'error' });
  }
}

export async function cloneSession() {
  try {
    const res = await pi.rpc<{ cancelled?: boolean }>({ type: 'clone' });
    if (res?.cancelled) {
      app.addNote({ text: 'Cloning was cancelled by an extension.' });
      return;
    }
    await reloadSession();
    app.toast('Conversation duplicated');
  } catch (e) {
    app.addNote({ text: `Could not duplicate conversation: ${errMessage(e)}`, tone: 'error' });
  }
}

export async function showSessionCard() {
  const epoch = app.sessionEpoch;
  const seq = ++app.statsSeq;
  let fresh: SessionStats | null = null;
  try {
    const stats = await pi.rpc<SessionStats>({ type: 'get_session_stats' });
    if (stats) {
      fresh = stats;
      if (epoch === app.sessionEpoch && seq === app.statsSeq) app.stats = stats;
    }
  } catch {
    /* use cached stats */
  }
  if (epoch !== app.sessionEpoch) return; // session changed while waiting
  const s = fresh ?? app.stats;
  const tokens = s?.tokens;
  const ctx = s?.contextUsage;
  const lines = [
    `id:        ${s?.sessionId || app.sessionId || '—'}`,
    `file:      ${s?.sessionFile || app.sessionFile || '—'}`,
    `workspace: ${app.currentCwd || '—'}`,
    `model:     ${app.model ? `${app.model.provider}/${app.model.id}` : '—'} · thinking ${app.thinkingLevel}`,
    `messages:  ${s?.totalMessages ?? app.messages.length} (user ${s?.userMessages ?? '—'} · assistant ${s?.assistantMessages ?? '—'})`,
    `tools:     ${s?.toolCalls ?? 0} calls · ${s?.toolResults ?? 0} results`,
    `tokens:    input ${fmtNum(tokens?.input)} · output ${fmtNum(tokens?.output)} · cache read ${fmtNum(tokens?.cacheRead)} · write ${fmtNum(tokens?.cacheWrite)}`,
    `context:   ${
      ctx && ctx.contextWindow
        ? `${ctx.tokens == null ? '—' : '~' + fmtNum(ctx.tokens)} / ${fmtNum(ctx.contextWindow)}${ctx.percent == null ? '' : ` (${Math.round(ctx.percent)}%)`}`
        : '—'
    }`,
    `cost:      $${(s?.cost ?? 0).toFixed(4)}`,
  ];
  app.addNote({ text: 'Session details', title: 'Session', detail: lines.join('\n') });
}

function helpText(): string {
  const cmdLines = BUILTINS.map((b) => `  /${b.name}${b.argHint ? ' ' + b.argHint : ''}`.padEnd(26) + b.description);
  return [
    'Shortcuts',
    '  Enter'.padEnd(26) + 'Send message',
    '  Shift+Enter'.padEnd(26) + 'New line',
    '  /'.padEnd(26) + 'Open command options',
    '  Esc'.padEnd(26) + 'Close panel / stop the current reply',
    '  Ctrl+V'.padEnd(26) + 'Paste an image from the clipboard',
    '  Drag & drop'.padEnd(26) + 'Attach images',
    '',
    'Commands',
    ...cmdLines,
    '',
    'Templates, skills and extension commands appear automatically in the / menu.',
  ].join('\n');
}

export function showHelpCard() {
  app.addNote({ text: 'Help', title: 'TerAI — help', detail: helpText() });
}

async function copyLastReply() {
  const res = await pi.rpc<{ text?: string | null }>({ type: 'get_last_assistant_text' });
  const text = res?.text ?? '';
  if (!text) {
    app.addNote({ text: 'There is no reply to copy yet.' });
    return;
  }
  const ok = await copyText(text);
  app.toast(ok ? 'Copied last reply' : 'Could not access the clipboard');
}

async function exportWithDialog() {
  const base = (app.assistantName || 'TerAI').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const date = new Date().toISOString().slice(0, 10);
  const path = await saveDialog({
    title: 'Export conversation',
    defaultPath: `${base}-${date}.html`,
    filters: [{ name: 'HTML', extensions: ['html'] }],
  });
  if (typeof path === 'string' && path.trim()) await doExport(path);
}

async function doExport(path: string) {
  const res = await pi.rpc<{ path?: string }>({ type: 'export_html', outputPath: path });
  const out = res?.path || path;
  app.toast(`Exported to ${out}`);
  app.addNote({ text: `Conversation exported to ${out}` });
}

/* ------------------------------------------------------------------ */
/* workspace / settings actions                                        */
/* ------------------------------------------------------------------ */

export async function pickWorkspaceFolder(current: string): Promise<string | null> {
  try {
    const picked = await openDialog({
      directory: true,
      multiple: false,
      defaultPath: current || undefined,
      title: 'Choose a workspace folder',
    });
    const dir = Array.isArray(picked) ? picked[0] : picked;
    return typeof dir === 'string' && dir ? dir : null;
  } catch (e) {
    app.addNote({ text: `Could not open the folder picker: ${errMessage(e)}`, tone: 'error' });
    return null;
  }
}

export async function changeWorkspaceDialog() {
  closePicker();
  const dir = await pickWorkspaceFolder(app.currentCwd || app.workspace);
  if (dir) await changeWorkspace(dir);
}

export async function changeWorkspace(dir: string) {
  if (app.isStreaming) {
    app.addNote({ text: 'Stop the current reply before changing the workspace.' });
    return;
  }
  const prevWorkspace = app.workspace;
  const prevSettings = app.settings;
  app.workspace = dir;
  app.settings = { ...app.settings, workspace: dir };
  const ok = await startFresh();
  if (!ok) {
    app.workspace = prevWorkspace;
    app.settings = prevSettings;
    app.addNote({ text: `Could not start pi in ${dir}. Keeping the previous workspace.`, tone: 'error' });
    return;
  }
  try {
    localStorage.setItem('terai.workspace', dir);
  } catch {
    /* ignore */
  }
  persistSettings();
  app.addNote({ text: `Workspace set to ${dir} — started a new conversation there.` });
}
