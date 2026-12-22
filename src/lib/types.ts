export interface ImageContent {
  type: 'image';
  data: string;
  mimeType: string;
}

export interface TextContent {
  type: 'text';
  text: string;
}

export interface ThinkingContent {
  type: 'thinking';
  thinking: string;
  redacted?: boolean;
}

export interface ToolCall {
  type: 'toolCall';
  id: string;
  name: string;
  arguments: Record<string, any>;
  namespace?: string;
}

export type AssistantBlock = TextContent | ThinkingContent | ToolCall;

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning?: number;
  totalTokens: number;
  cost: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    total: number;
  };
}

export interface UserMessage {
  role: 'user';
  content: string | (TextContent | ImageContent)[];
  timestamp: number;
}

export interface AssistantMessage {
  role: 'assistant';
  content: AssistantBlock[];
  api?: string;
  provider?: string;
  model?: string;
  usage?: Usage;
  stopReason?: string;
  errorMessage?: string;
  timestamp: number;
  thinkingLevel?: string;
}

export interface ToolResultMessage {
  role: 'toolResult';
  toolCallId: string;
  toolName: string;
  content: (TextContent | ImageContent)[];
  details?: any;
  isError: boolean;
  timestamp: number;
}

export interface BashExecutionMessage {
  role: 'bashExecution';
  command: string;
  output: string;
  exitCode?: number;
  cancelled?: boolean;
  truncated?: boolean;
  timestamp: number;
}

export interface CompactionSummaryMessage {
  role: 'compactionSummary';
  summary: string;
  tokensBefore?: number;
  timestamp: number;
}

export interface GenericMessage {
  role: string;
  content?: any;
  timestamp?: number;
  [key: string]: any;
}

export type PiMessage =
  | UserMessage
  | AssistantMessage
  | ToolResultMessage
  | BashExecutionMessage
  | CompactionSummaryMessage
  | GenericMessage;

export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
  api?: string;
  reasoning?: boolean;
  input?: string[];
  contextWindow?: number;
  maxTokens?: number;
  cost?: any;
  thinkingLevelMap?: Record<string, string | null>;
  [key: string]: any;
}

export interface SessionInfo {
  path: string;
  id: string;
  name?: string | null;
  first_user: string;
  cwd: string;
  updated_ms: number;
  preview: string;
  messages: number;
}

export interface CommandInfo {
  name: string;
  description?: string;
  source: 'extension' | 'prompt' | 'skill' | string;
  sourceInfo?: any;
}

export interface SessionStats {
  sessionFile?: string;
  sessionId?: string;
  userMessages?: number;
  assistantMessages?: number;
  toolCalls?: number;
  toolResults?: number;
  totalMessages?: number;
  tokens?: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number };
  cost?: number;
  contextUsage?: { tokens: number | null; contextWindow: number; percent: number | null } | null;
}

export interface PiStateResponse {
  model?: ModelInfo;
  thinkingLevel?: string;
  isStreaming?: boolean;
  isCompacting?: boolean;
  sessionFile?: string;
  sessionId?: string;
  sessionName?: string;
  messageCount?: number;
}

export interface ToolExecState {
  name?: string;
  args?: any;
  status: 'running' | 'done' | 'error';
  result?: any;
  partialResult?: any;
  isError?: boolean;
  durationMs?: number;
  startedAt: number;
}

export interface PiInfo {
  home: string;
  agent_dir: string;
  sessions_dir: string;
  node: string;
  cli: string;
  pi_found: boolean;
}

export interface FeedNote {
  id: number;
  ts: number;
  text: string;
  title?: string;
  detail?: string;
  tone?: 'normal' | 'error';
}

export interface ExtensionUIRequest {
  id: string;
  type?: string;
  method: 'select' | 'confirm' | 'input' | 'editor' | string;
  title?: string;
  message?: string;
  options?: string[];
  placeholder?: string;
  prefill?: string;
  timeout?: number;
}

export interface StoredSettings {
  assistantName: string;
  avatarDataUrl: string | null;
  userName: string;
  userAvatarDataUrl: string | null;
  userStatus: string;
  theme: string;
  glass: boolean;
  reduceMotion: boolean | null;
  workspace: string;
}

export interface PickerState {
  type: 'model' | 'thinking' | 'resume' | 'fork' | 'rewind' | 'settings';
  query?: string;
  forkMessages?: { entryId: string; text: string }[];
  rewindMessages?: { entryId: string; text: string }[];
}

export interface TextPromptRequest {
  title: string;
  label?: string;
  value?: string;
  placeholder?: string;
  confirmLabel?: string;
  onSubmit: (value: string) => void;
  onCancel?: () => void;
}

export type CtxIcon = 'trash' | 'archive' | 'unarchive' | 'rename' | 'cut' | 'copy' | 'paste' | 'select-all';

export interface CtxMenuItem {
  id: string;
  label: string;
  icon?: CtxIcon;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  onSelect: () => void;
}

export interface ConfirmDialogRequest {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  icon?: CtxIcon;
  onConfirm: () => void;
}

export interface TabMeta {
  id: string;
  title: string;
  running: boolean;
  errored?: boolean;
}

export interface PromptFileRef {
  name: string;
  path: string;
  size?: number;
}
