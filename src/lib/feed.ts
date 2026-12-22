import type {
  AssistantMessage,
  FeedNote,
  ImageContent,
  PiMessage,
  ToolCall,
  ToolExecState,
  ToolResultMessage,
} from './types';

export interface ThinkingView {
  text: string;
  redacted?: boolean;
}

interface BaseItem {
  key: string;
  sourceIndex?: number;
  ts: number;
  fresh: boolean;
  sender: 'user' | 'assistant' | 'system';
}

export interface FeedUserItem extends BaseItem {
  kind: 'user';
  sender: 'user';
  text: string;
  images: ImageContent[];
}

export interface FeedAssistantItem extends BaseItem {
  kind: 'assistant';
  sender: 'assistant';
  text: string;
  thinking: ThinkingView[];
  error?: string;
  aborted?: boolean;
  streaming?: boolean;
}

export interface FeedToolItem extends BaseItem {
  kind: 'tool';
  sender: 'assistant';
  toolCallId: string;
  name: string;
  args: Record<string, any>;
  status: 'pending' | 'running' | 'done' | 'error';
  content: any[];
  details?: any;
  durationMs?: number;
}

export interface FeedBashItem extends BaseItem {
  kind: 'bash';
  sender: 'assistant';
  command: string;
  output: string;
  exitCode?: number;
  cancelled?: boolean;
}

export interface FeedSysNoteItem extends BaseItem {
  kind: 'sysnote';
  sender: 'system';
  text: string;
  title?: string;
  detail?: string;
  meta?: string;
  collapsible?: boolean;
  tone?: 'normal' | 'error';
}

function compactTokenCount(n: unknown): string {
  if (typeof n !== 'number' || !isFinite(n) || n <= 0) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1000).toFixed(0)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
}

function compactionMeta(msg: any): string | undefined {
  const before = typeof msg.tokensBefore === 'number' ? msg.tokensBefore : undefined;
  const after = typeof msg.estimatedTokensAfter === 'number' ? msg.estimatedTokensAfter : undefined;
  if (before == null && after == null) return undefined;
  if (before != null && after != null) {
    const saved = before > 0 ? Math.round((1 - after / before) * 100) : 0;
    return `~${compactTokenCount(before)} → ~${compactTokenCount(after)} tokens${saved > 0 ? ` · ${saved}% smaller` : ''}`;
  }
  if (before != null) return `~${compactTokenCount(before)} tokens before compaction`;
  return `~${compactTokenCount(after)} tokens after compaction`;
}

function assistantErrorText(raw: string): string {
  if (/authentication_error|invalid credential|invalid x-api-key|incorrect api key|api key not valid|api_key_invalid|api key appears to be invalid/i.test(raw)) {
    return `Authentication failed — the provider rejected the saved API key.\nOpen Settings → pi account → Sign in to pi… to enter a valid key for the right provider, then click Reconnect.\n\n${raw}`;
  }
  return raw;
}

export type FeedItem = FeedUserItem | FeedAssistantItem | FeedToolItem | FeedBashItem | FeedSysNoteItem;

export type FeedRow =
  | { type: 'divider'; key: string; label: string }
  | { type: 'item'; key: string; item: FeedItem; showHeader: boolean };

export function normalizeBlocks(content: unknown): any[] {
  if (typeof content === 'string') return content ? [{ type: 'text', text: content }] : [];
  if (Array.isArray(content)) return content;
  return [];
}

function splitUserContent(content: unknown): { text: string; images: ImageContent[] } {
  const blocks = normalizeBlocks(content);
  const texts: string[] = [];
  const images: ImageContent[] = [];
  for (const b of blocks) {
    if (!b) continue;
    if (b.type === 'text' && typeof b.text === 'string') texts.push(b.text);
    else if (b.type === 'image' && b.data && b.mimeType) {
      images.push({ type: 'image', data: b.data, mimeType: b.mimeType });
    }
  }
  return { text: texts.join('\n'), images };
}

function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function dayLabel(ts: number, now = Date.now()): string {
  const a = new Date(ts);
  const b = new Date(now);
  const startA = new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime();
  const startB = new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime();
  const diff = Math.round((startB - startA) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return a.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: a.getFullYear() === b.getFullYear() ? undefined : 'numeric',
  });
}

export function formatClock(ts: number): string {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function toolItem(
  tc: ToolCall,
  tr: ToolResultMessage | undefined,
  exec: ToolExecState | undefined,
  ts: number,
  fresh: boolean,
  key: string,
  sourceIndex?: number,
): FeedToolItem {
  const args = tc.arguments && typeof tc.arguments === 'object' ? tc.arguments : exec?.args && typeof exec.args === 'object' ? exec.args : {};
  let status: FeedToolItem['status'];
  if (exec) {
    status = exec.status === 'running' ? 'running' : exec.status === 'error' || exec.isError || tr?.isError ? 'error' : 'done';
  } else if (tr) {
    status = tr.isError ? 'error' : 'done';
  } else {
    status = 'pending';
  }

  let content: any[] = [];
  if (tr && Array.isArray(tr.content) && tr.content.length) content = tr.content;
  else if (exec?.result?.content && Array.isArray(exec.result.content) && status !== 'running') content = exec.result.content;
  else if (exec?.partialResult?.content && Array.isArray(exec.partialResult.content)) content = exec.partialResult.content;
  else if (exec?.result?.content && Array.isArray(exec.result.content)) content = exec.result.content;

  const details = tr?.details ?? exec?.result?.details;

  return {
    kind: 'tool',
    sender: 'assistant',
    key,
    sourceIndex,
    toolCallId: tc.id,
    name: tc.name || exec?.name || 'tool',
    args,
    status,
    content,
    details,
    durationMs: exec?.durationMs,
    ts,
    fresh,
  };
}

export interface BuildFeedInput {
  messages: PiMessage[];
  draft: AssistantMessage | null;
  toolExec: Record<string, ToolExecState>;
  notes: FeedNote[];
  loadedAt: number;
}

export function buildRows(input: BuildFeedInput): FeedRow[] {
  const { messages, draft, toolExec, notes, loadedAt } = input;
  const now = Date.now();
  const items: FeedItem[] = [];

  const toolResults = new Map<string, ToolResultMessage>();
  const referencedToolCalls = new Set<string>();
  for (const m of messages) {
    if (m.role === 'toolResult') {
      const tr = m as ToolResultMessage;
      if (tr.toolCallId) toolResults.set(tr.toolCallId, tr);
    }
  }

  const freshFor = (ts: number) => ts >= loadedAt - 1500;

  messages.forEach((raw, i) => {
    const msg = raw as any;
    const ts = typeof msg.timestamp === 'number' && msg.timestamp > 0 ? msg.timestamp : now;
    const fresh = freshFor(ts);

    switch (msg.role) {
      case 'user': {
        const { text, images } = splitUserContent(msg.content);
        if (text.trim() || images.length) {
          items.push({ kind: 'user', sender: 'user', key: `user-${i}`, sourceIndex: i, text, images, ts, fresh });
        }
        break;
      }
      case 'assistant': {
        const am = msg as AssistantMessage;
        const blocks: any[] = Array.isArray(am.content) ? am.content : [];
        const thinking: ThinkingView[] = blocks
          .filter((b) => b && b.type === 'thinking')
          .map((b) => ({ text: String(b.thinking ?? ''), redacted: !!b.redacted }))
          .filter((t) => t.text.trim().length > 0);
        const text = blocks
          .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
          .map((b) => b.text)
          .join('\n\n');
        const error = am.stopReason === 'error' ? assistantErrorText(am.errorMessage || 'The request failed.') : undefined;
        const aborted = am.stopReason === 'aborted';

        if (text.trim() || thinking.length || error) {
          items.push({
            kind: 'assistant',
            sender: 'assistant',
            key: `assistant-${i}`,
            sourceIndex: i,
            text,
            thinking,
            error,
            aborted,
            ts,
            fresh,
          });
        }

        for (const b of blocks) {
          if (b && b.type === 'toolCall' && b.id) {
            const tc = b as ToolCall;
            referencedToolCalls.add(tc.id);
            items.push(toolItem(tc, toolResults.get(tc.id), toolExec[tc.id], ts, fresh, `tool-${tc.id}`, i));
          }
        }
        break;
      }
      case 'toolResult': {
        // merged into the matching toolCall above / via toolExec overlay
        break;
      }
      case 'bashExecution': {
        items.push({
          kind: 'bash',
          sender: 'assistant',
          key: `bash-${i}`,
          sourceIndex: i,
          command: String(msg.command ?? ''),
          output: String(msg.output ?? ''),
          exitCode: typeof msg.exitCode === 'number' ? msg.exitCode : undefined,
          cancelled: !!msg.cancelled,
          ts,
          fresh,
        });
        break;
      }
      case 'compactionSummary': {
        items.push({
          kind: 'sysnote',
          sender: 'system',
          key: `compaction-${i}`,
          text: 'Context compacted',
          title: 'Context compacted',
          detail: typeof msg.summary === 'string' ? msg.summary.slice(0, 12000) : undefined,
          meta: compactionMeta(msg),
          collapsible: true,
          ts,
          fresh: false,
        });
        break;
      }
      case 'branchSummary': {
        items.push({
          kind: 'sysnote',
          sender: 'system',
          key: `branch-${i}`,
          text: 'Switched conversation branch',
          ts,
          fresh: false,
        });
        break;
      }
      case 'custom': {
        if (msg.display) {
          const { text } = splitUserContent(msg.content);
          if (text.trim()) {
            items.push({
              kind: 'assistant',
              sender: 'assistant',
              key: `custom-${i}`,
              sourceIndex: i,
              text,
              thinking: [],
              ts,
              fresh,
            });
          }
        }
        break;
      }
      default:
        break;
    }
  });

  // live streaming assistant draft
  if (draft) {
    const blocks: any[] = Array.isArray(draft.content) ? draft.content : [];
    const thinking: ThinkingView[] = blocks
      .filter((b) => b && b.type === 'thinking')
      .map((b) => ({ text: String(b.thinking ?? ''), redacted: !!b.redacted }))
      .filter((t) => t.text.trim().length > 0);
    const text = blocks
      .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text)
      .join('\n\n');
    const ts = draft.timestamp || now;

    if (text || thinking.length) {
      items.push({
        kind: 'assistant',
        sender: 'assistant',
        key: 'draft-assistant',
        text,
        thinking,
        streaming: true,
        ts,
        fresh: true,
      });
    }

    for (const b of blocks) {
      if (b && b.type === 'toolCall' && b.id) {
        const tc = b as ToolCall;
        referencedToolCalls.add(tc.id);
        items.push(toolItem(tc, undefined, toolExec[tc.id], ts, true, `tool-${tc.id}-draft`));
      }
    }
  }

  // Render orphaned tool results whose tool call is no longer in the active history
  // (forked/truncated transcripts) instead of silently dropping them.
  for (const [id, tr] of toolResults) {
    if (referencedToolCalls.has(id)) continue;
    const synthetic = { type: 'toolCall', id, name: tr.toolName || 'tool', arguments: {} } as ToolCall;
    items.push(toolItem(synthetic, tr, toolExec[id], tr.timestamp || now, false, `tool-orphan-${id}`));
  }

  for (const n of notes) {
    items.push({
      kind: 'sysnote',
      sender: 'system',
      key: `note-${n.id}`,
      text: n.text,
      title: n.title,
      detail: n.detail,
      tone: n.tone,
      ts: n.ts,
      fresh: true,
    });
  }

  // Chronological order: notes/cards created during a conversation interleave correctly.
  items.sort((a, b) => a.ts - b.ts);

  const rows: FeedRow[] = [];
  let prevSender: string | null = null;
  let prevTs = 0;
  let prevDay = '';

  items.forEach((item, idx) => {
    const day = dayKey(item.ts);
    if (day !== prevDay) {
      rows.push({ type: 'divider', key: `divider-${day}-${idx}`, label: dayLabel(item.ts, now) });
      prevDay = day;
      prevSender = null;
    }

    let showHeader = false;
    if (item.sender !== 'system') {
      showHeader = prevSender !== item.sender || item.ts - prevTs > 5 * 60 * 1000;
    }

    rows.push({ type: 'item', key: item.key, item, showHeader });

    if (item.sender === 'system') {
      prevSender = null;
    } else {
      prevSender = item.sender;
      prevTs = item.ts;
    }
  });

  return rows;
}
