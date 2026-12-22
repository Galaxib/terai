import type {
  AssistantMessage,
  CommandInfo,
  ConfirmDialogRequest,
  ExtensionUIRequest,
  FeedNote,
  ModelInfo,
  PiMessage,
  PickerState,
  SessionInfo,
  SessionStats,
  StoredSettings,
  TextPromptRequest,
  TabMeta,
  ToolExecState,
} from './types';
import { logError } from './logger';

export interface ToolToast {
  id: number;
  text: string;
}

class AppState {
  // multi-session tabs (metadata shown in the tab bar)
  tabs = $state<TabMeta[]>([]);
  activeTabId = $state('');

  // per-tab runtime counters / scratch values, swapped with the tab snapshot
  draftToolArgs: Record<number, string> = {};
  sessionEpoch = 0;
  statsSeq = 0;
  levelsSeq = 0;

  // connection
  connected = $state(false);
  connecting = $state(true);
  connectionError = $state<string | null>(null);
  stderrLines = $state<string[]>([]);
  piFound = $state(true);

  // identity / paths
  home = $state('');
  workspace = $state('');
  cwd = $state('');

  // agent state
  model = $state<ModelInfo | null>(null);
  models = $state<ModelInfo[]>([]);
  thinkingLevel = $state('off');
  thinkingLevels = $state<string[]>(['off']);
  sessionId = $state('');
  sessionFile = $state('');
  sessionName = $state('');
  isStreaming = $state(false);
  isCompacting = $state(false);
  /** when true, the message feed slides out to the left (header + composer stay) */
  messagesHidden = $state(false);
  queue = $state<{ steering: any[]; followUp: any[] }>({ steering: [], followUp: [] });
  retryNote = $state<string | null>(null);

  // conversation
  messages = $state<PiMessage[]>([]);
  draft = $state<AssistantMessage | null>(null);
  toolExec = $state<Record<string, ToolExecState>>({});
  notes = $state<FeedNote[]>([]);

  // resources
  sessions = $state<SessionInfo[]>([]);
  archived = $state<string[]>([]);
  commands = $state<CommandInfo[]>([]);
  stats = $state<SessionStats | null>(null);

  // settings / chrome
  settings = $state<StoredSettings>({
    assistantName: 'TerAI',
    avatarDataUrl: null,
    userName: 'You',
    userAvatarDataUrl: null,
    userStatus: '',
    theme: 'midnight',
    glass: false,
    reduceMotion: null,
    workspace: '',
  });
  sidebarCollapsed = $state(false);

  // overlays
  picker = $state.raw<PickerState | null>(null);
  textPrompt = $state.raw<TextPromptRequest | null>(null);
  confirmDialog = $state.raw<ConfirmDialogRequest | null>(null);
  pendingUI = $state<ExtensionUIRequest[]>([]);
  lightbox = $state.raw<{ src: string; alt?: string } | null>(null);
  toasts = $state<ToolToast[]>([]);

  // composer
  composerText = $state('');
  composerFocusRev = $state(0);

  // rendering controls
  loadedAt = $state(0);
  scrollRev = $state(0);
  pinBottomRev = $state(0);
  dragging = $state(false);

  private noteSeq = 1;
  private toastSeq = 1;

  get assistantName(): string {
    return this.settings.assistantName?.trim() || 'TerAI';
  }

  get userName(): string {
    return this.settings.userName?.trim() || 'You';
  }

  get activeSession(): SessionInfo | null {
    return this.sessions.find((s) => s.path === this.sessionFile) ?? null;
  }

  get currentCwd(): string {
    return this.activeSession?.cwd || this.cwd || this.workspace;
  }

  isArchived(path: string): boolean {
    return this.archived.includes(path);
  }

  get sessionTitle(): string {
    if (this.sessionName?.trim()) return this.sessionName.trim();
    const active = this.activeSession;
    if (active?.name?.trim()) return active.name.trim();
    if (active?.first_user?.trim()) return active.first_user.trim();
    for (const m of this.messages) {
      if (m.role === 'user') {
        const c = (m as any).content;
        const text = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b: any) => b?.type === 'text').map((b: any) => b.text).join(' ') : '';
        const clean = text.replace(/\s+/g, ' ').trim();
        if (clean) return clean.length > 48 ? clean.slice(0, 48) + '…' : clean;
      }
    }
    return 'New chat';
  }

  bumpScroll() {
    this.scrollRev++;
  }

  pinBottom() {
    this.pinBottomRev++;
    this.scrollRev++;
  }

  addNote(note: { text: string; title?: string; detail?: string; tone?: 'normal' | 'error'; ts?: number }) {
    if (note.tone === 'error') logError('note', note.detail || note.text);
    const item: FeedNote = {
      id: this.noteSeq++,
      ts: note.ts ?? Date.now(),
      text: note.text,
      title: note.title,
      detail: note.detail,
      tone: note.tone,
    };
    this.notes = [...this.notes, item];
    this.messagesHidden = false; // surface notes/cards if the feed was hidden
    this.bumpScroll();
  }

  toast(text: string) {
    if (!text) return;
    const id = this.toastSeq++;
    this.toasts = [...this.toasts, { id, text }];
    setTimeout(() => {
      this.toasts = this.toasts.filter((t) => t.id !== id);
    }, 2400);
  }

  focusComposer() {
    this.composerFocusRev++;
  }
}

export const app = new AppState();
