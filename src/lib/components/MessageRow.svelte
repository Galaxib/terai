<script lang="ts">
  import { Copy, Rewind, Terminal, ChevronRight, FileText } from '@lucide/svelte';
  import Avatar from './Avatar.svelte';
  import Markdown from './Markdown.svelte';
  import ToolCard from './ToolCard.svelte';
  import ThinkingIcon from './icons/ThinkingIcon.svelte';
  import { app } from '../state.svelte';
  import { rewindToMessageAt } from '../session';
  import { copyText } from '../clipboard';
  import { formatClock, type FeedItem } from '../feed';
  import { imageSrc } from '../images';

  let { item, showHeader }: { item: FeedItem; showHeader: boolean } = $props();

  let isUser = $derived(item.sender === 'user');
  let displayName = $derived(isUser ? app.userName : app.assistantName);
  let avatarImage = $derived(isUser ? app.settings.userAvatarDataUrl : app.settings.avatarDataUrl);

  let userView = $derived.by(() => {
    if (item.kind !== 'user') return { text: '', files: [] as string[] };
    const raw = item.text || '';
    const m = /^\[Attached files — saved on disk; use your tools to read them if relevant:\n([\s\S]*?)\]\n\n/.exec(raw);
    if (!m) return { text: raw, files: [] as string[] };
    const files = m[1]
      .split('\n')
      .map((line) => {
        const mm = /^- (.*) \(([^()]+)\)$/.exec(line.trim());
        if (!mm) return line.replace(/^- /, '').trim();
        const inner = mm[2];
        const comma = inner.lastIndexOf(', ');
        return comma > 0 ? inner.slice(0, comma) : inner;
      })
      .filter(Boolean);
    return { text: raw.slice(m[0].length), files };
  });

  let contentEl: HTMLDivElement | undefined;
  let bashOpen = $state(false);
  let noteOpen = $state(false);
  let thinkingOpen = $state(false);
  let thinkingAutoOpened = $state(false);
  let thinkingFollow = $state(true);
  let liveThinking = $derived(item.kind === 'assistant' && item.streaming && item.thinking.length > 0);
  $effect(() => {
    if (liveThinking && !thinkingAutoOpened) {
      thinkingOpen = true;
      thinkingAutoOpened = true;
      thinkingFollow = true;
    } else if (!item.streaming && thinkingAutoOpened) {
      thinkingAutoOpened = false;
      thinkingOpen = false;
    }
  });

  function onThinkingScroll(e: Event) {
    const el = e.currentTarget as HTMLElement;
    // Follow only while the reader is pinned to the very bottom; scrolling up
    // to read earlier reasoning pauses the live auto-scroll until they return.
    thinkingFollow = el.scrollHeight - el.scrollTop - el.clientHeight <= 2;
  }

  // Keep a long live thought pinned to its newest lines while following.
  $effect(() => {
    if (!item.streaming || item.kind !== 'assistant') return;
    if (!thinkingFollow) return;
    void item.thinking.map((t) => t.text.length).join(',');
    const bodies = contentEl?.querySelectorAll<HTMLElement>('.thinking-body');
    bodies?.forEach((b) => {
      b.scrollTop = b.scrollHeight;
    });
  });

  function copyBody() {
    let text = '';
    if (item.kind === 'user') text = userView.text || item.text;
    else if (item.kind === 'assistant') text = item.text;
    else if (item.kind === 'tool') {
      text = (item.content ?? [])
        .filter((c: any) => c && c.type === 'text' && typeof c.text === 'string')
        .map((c: any) => c.text)
        .join('\n');
    } else if (item.kind === 'bash') text = item.output;
    if (!text.trim()) text = item.kind === 'user' ? '[image]' : '';
    if (!text) return;
    copyText(text).then((ok) => app.toast(ok ? 'Copied' : 'Could not copy'));
  }

  function rewindBody() {
    const index = item.sourceIndex ?? Math.max(0, app.messages.length - 1);
    void rewindToMessageAt(index);
  }
</script>

{#if item.kind === 'sysnote'}
  {#if item.detail}
    {#if item.collapsible}
      <div class="sys-card fresh" class:error={item.tone === 'error'}>
        <div class="embed sys-embed">
          <button
            class="embed-head sys-toggle"
            type="button"
            onclick={() => (noteOpen = !noteOpen)}
            aria-expanded={noteOpen}
          >
            <span class="chev" class:open={noteOpen}><ChevronRight size={14} /></span>
            <span class="embed-title">{item.title || item.text}</span>
            {#if item.meta}<span class="sys-meta">{item.meta}</span>{/if}
            <span class="sys-toggle-hint">{noteOpen ? 'Hide summary' : 'Show summary'}</span>
          </button>
          {#if noteOpen}
            <div class="sys-md"><Markdown text={item.detail} /></div>
          {/if}
        </div>
      </div>
    {:else}
      <div class="sys-card fresh" class:error={item.tone === 'error'}>
        <div class="embed sys-embed">
          <div class="embed-head static">
            <span class="embed-title">{item.title || item.text}</span>
          </div>
          <pre class="sys-pre">{item.detail}</pre>
        </div>
      </div>
    {/if}
  {:else}
    <div class="sys-line fresh" class:error={item.tone === 'error'}>
      <span>{item.text}</span>
    </div>
  {/if}
{:else}
  <div class="msg {item.kind}" class:fresh={item.fresh} class:grouped={!showHeader} class:from-user={isUser}>
    <div class="msg-avatar-col">
      {#if showHeader}
        <Avatar name={displayName} image={avatarImage} size={40} />
      {:else}
        <span class="hover-time">{formatClock(item.ts)}</span>
      {/if}
    </div>

    <div class="msg-content" bind:this={contentEl}>
      {#if showHeader}
        <div class="msg-head">
          <span class="msg-author">{displayName}</span>
          {#if !isUser}
            <span class="app-tag" title="Works through the pi agent">APP</span>
          {/if}
          <span class="msg-time">{formatClock(item.ts)}</span>
        </div>
      {/if}

      {#if item.kind === 'user'}
        {#if userView.files.length}
          <div class="user-files">
            {#each userView.files as f, i (i)}
              <span class="user-file"><FileText size={12} /> {f}</span>
            {/each}
          </div>
        {/if}
        {#if userView.text}
          <div class="msg-text plain">{userView.text}</div>
        {/if}
        {#if item.images.length}
          <div class="img-grid">
            {#each item.images as img, i (i)}
              <button class="img-thumb" onclick={() => (app.lightbox = { src: imageSrc(img), alt: 'Attached image' })} title="Open image">
                <img src={imageSrc(img)} alt="Attached image" loading="lazy" />
              </button>
            {/each}
          </div>
        {/if}
      {:else if item.kind === 'assistant'}
        {#if item.thinking.length}
          {#each item.thinking as t, i (i)}
            <details class="thinking" class:live={item.streaming} bind:open={thinkingOpen}>
              <summary>
                {#if item.streaming}
                  <span class="thinking-ico"><ThinkingIcon size={14} /></span>
                  <span class="thinking-label">Thinking…</span>
                {:else}
                  <span class="thinking-label">Thought process</span>
                {/if}
              </summary>
              <div class="thinking-body" onscroll={onThinkingScroll}>{t.text}</div>
            </details>
          {/each}
        {/if}
        {#if item.text.trim()}
          <div class="assistant-text">
            <Markdown text={item.text} />{#if item.streaming}<span class="stream-caret" aria-hidden="true"></span>{/if}
          </div>
        {:else if item.streaming && !item.thinking.length}
          <span class="stream-caret solo" aria-hidden="true"></span>
        {/if}
        {#if item.error}
          <div class="msg-error">⚠ {item.error}</div>
        {:else if item.aborted && !item.text.trim()}
          <div class="msg-muted">Reply stopped.</div>
        {/if}
      {:else if item.kind === 'tool'}
        <ToolCard {item} />
      {:else if item.kind === 'bash'}
        <div class="embed bash-embed">
          <button class="embed-head" onclick={() => (bashOpen = !bashOpen)} aria-expanded={bashOpen}>
            <span class="chev" class:open={bashOpen}><ChevronRight size={14} /></span>
            <Terminal size={15} />
            <span class="embed-title">Run</span>
            <span class="embed-detail">{item.command}</span>
            {#if item.cancelled}
              <span class="embed-status">Cancelled</span>
            {:else if typeof item.exitCode === 'number'}
              <span class="embed-status">exit {item.exitCode}</span>
            {/if}
          </button>
          <div class="collapse" class:open={bashOpen}>
            <div class="collapse-inner">
              <div class="embed-body">
                <pre class="tool-pre">{item.output || '(no output)'}</pre>
              </div>
            </div>
          </div>
        </div>
      {/if}

      <div class="msg-actions">
        <button onclick={copyBody} title="Copy message" aria-label="Copy message">
          <Copy size={15} />
        </button>
        <button onclick={rewindBody} title="Rewind to before this message" aria-label="Rewind to before this message">
          <Rewind size={15} />
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .msg {
    display: flex;
    gap: 0;
    padding: 2px 0 2px 0;
    margin-top: 14px;
    position: relative;
  }
  .msg.grouped {
    margin-top: 0;
    padding-top: 1px;
    padding-bottom: 1px;
  }
  .msg.fresh {
    animation: msgIn 0.18s var(--ease) both;
  }
  .msg-avatar-col {
    width: 40px;
    flex: none;
    margin-right: 14px;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    padding-top: 1px;
    position: relative;
  }
  .hover-time {
    font-size: 10px;
    line-height: 20px;
    color: var(--text-4);
    opacity: 0;
    transition: opacity 0.14s var(--ease);
    white-space: nowrap;
    user-select: none;
  }
  .msg.grouped:hover .hover-time {
    opacity: 1;
  }
  .msg-content {
    flex: 1;
    min-width: 0;
    position: relative;
    padding-right: 12px;
  }
  .msg-head {
    display: flex;
    align-items: baseline;
    user-select: none;
    gap: 7px;
    line-height: 20px;
    margin-bottom: 2px;
  }
  .msg-author {
    font-weight: 650;
    color: var(--text-strong);
    font-size: 15px;
  }
  .msg.from-user .msg-author {
    color: var(--text-2);
  }
  .app-tag {
    background: var(--bg-raised);
    border: 1px solid var(--border-strong);
    color: var(--text-2);
    font-size: 9.5px;
    font-weight: 700;
    letter-spacing: 0.04em;
    padding: 1px 4px;
    border-radius: 4px;
    line-height: 1.25;
    position: relative;
    top: -1px;
    user-select: none;
  }
  .msg-time {
    font-size: 11px;
    color: var(--text-4);
    font-weight: 400;
  }
  .user-files {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 6px;
  }
  .user-file {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 8px;
    border-radius: 6px;
    background: var(--bg-well);
    border: 1px solid var(--border);
    font-size: 12px;
    font-weight: 600;
    color: var(--text-2);
    max-width: 280px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .msg-text {
    user-select: text;
    cursor: text;
    word-break: break-word;
    font-size: 15px;
    line-height: 1.5;
    color: var(--text);
  }
  .msg-text.plain {
    white-space: pre-wrap;
  }
  .assistant-text {
    user-select: text;
    cursor: text;
    min-height: 20px;
  }
  .stream-caret {
    display: inline-block;
    width: 2px;
    height: 15px;
    margin-left: 3px;
    vertical-align: -2px;
    background: var(--text-strong);
    border-radius: 2px;
    animation: caretBreath 1.15s ease-in-out infinite;
    opacity: 0.8;
  }
  .stream-caret.solo {
    margin-left: 0;
  }
  @keyframes caretBreath {
    0%,
    100% {
      opacity: 0.25;
      transform: scaleY(0.84);
    }
    50% {
      opacity: 0.9;
      transform: scaleY(1);
    }
  }
  .msg-muted {
    color: var(--text-4);
    font-size: 13px;
    font-style: italic;
  }
  .msg-error {
    margin-top: 6px;
    color: var(--text-strong);
    cursor: text;
    background: var(--bg-surface);
    border: 1px solid var(--border-strong);
    border-radius: 8px;
    padding: 9px 12px;
    font-size: 13.5px;
    white-space: pre-wrap;
    user-select: text;
  }
  .thinking {
    margin: 4px 0 8px;
    border-radius: 14px;
    background: transparent;
    border: 1px dashed transparent;
    overflow: hidden;
    transition:
      background-color 0.2s var(--ease),
      border-color 0.2s var(--ease),
      opacity 0.2s var(--ease);
  }
  .thinking summary {
    cursor: pointer;
    padding: 5px 9px;
    font-size: 12px;
    color: var(--text-4);
    user-select: none;
    list-style: none;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border-radius: 999px;
    transition:
      background-color 0.15s var(--ease),
      color 0.15s var(--ease);
  }
  .thinking summary::-webkit-details-marker {
    display: none;
  }
  .thinking summary::before {
    content: '▸';
    font-size: 11px;
    color: var(--text-4);
    transition: transform 0.18s var(--ease);
    display: inline-block;
  }
  .thinking[open] summary::before {
    transform: rotate(90deg);
  }
  .thinking summary:hover {
    background: color-mix(in srgb, var(--bg-surface) 75%, transparent);
    color: var(--text-2);
  }
  .thinking-ico {
    display: inline-flex;
    align-items: center;
    flex: none;
  }
  .thinking-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .thinking[open] {
    background: color-mix(in srgb, var(--think-accent) 8%, var(--bg-chat));
    border: 1px dashed color-mix(in srgb, var(--think-accent) 42%, var(--border));
    opacity: 0.94;
  }
  .thinking[open] summary {
    display: flex;
    width: 100%;
    padding: 8px 12px 4px;
    border-radius: 14px 14px 0 0;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.01em;
    color: color-mix(in srgb, var(--think-accent) 52%, var(--text-2));
    background: transparent;
  }
  .thinking[open] summary:hover {
    background: color-mix(in srgb, var(--think-accent) 6%, transparent);
  }
  .thinking.live[open] {
    border-color: color-mix(in srgb, var(--think-accent) 58%, var(--border));
    background: color-mix(in srgb, var(--think-accent) 10%, var(--bg-chat));
  }
  .thinking.live summary {
    color: color-mix(in srgb, var(--think-accent) 60%, var(--text-2));
  }
  .thinking.live summary::before {
    display: none;
  }
  .thinking-body {
    position: relative;
    margin-top: 2px;
    padding: 6px 16px 12px 38px;
    white-space: pre-wrap;
    font-family: Georgia, Cambria, 'Times New Roman', serif;
    font-style: italic;
    font-size: 13.5px;
    line-height: 1.65;
    color: color-mix(in srgb, var(--text-3) 86%, var(--think-accent));
    opacity: 0.9;
    max-height: 280px;
    overflow: auto;
    user-select: text;
    cursor: text;
  }
  .thinking-body::before {
    content: '“';
    position: absolute;
    left: 12px;
    top: 0;
    font-family: Georgia, 'Times New Roman', serif;
    font-style: normal;
    font-size: 30px;
    line-height: 1;
    color: color-mix(in srgb, var(--think-accent) 55%, var(--text-4));
    opacity: 0.85;
    pointer-events: none;
  }
  .thinking.live .thinking-body::before {
    animation: thinkQuotePulse 2.2s ease-in-out infinite;
  }
  @keyframes thinkQuotePulse {
    0%,
    100% {
      opacity: 0.45;
    }
    50% {
      opacity: 0.95;
    }
  }
  .msg-actions {
    position: absolute;
    top: -12px;
    right: 8px;
    display: flex;
    user-select: none;
    gap: 2px;
    background: var(--bg-overlay);
    border: 1px solid var(--border);
    border-radius: 7px;
    padding: 3px;
    opacity: 0;
    transform: translateY(3px);
    pointer-events: none;
    transition:
      opacity 0.14s var(--ease),
      transform 0.14s var(--ease);
    z-index: 5;
    box-shadow: 0 4px 16px var(--shadow);
  }
  .msg:hover .msg-actions,
  .msg:focus-within .msg-actions {
    opacity: 1;
    transform: none;
    pointer-events: auto;
  }
  .msg-actions button {
    width: 28px;
    height: 28px;
    display: grid;
    place-items: center;
    border-radius: 5px;
    color: var(--text-3);
    transition:
      background-color 0.13s var(--ease),
      color 0.13s var(--ease);
  }
  .msg-actions button:hover {
    background: var(--bg-active);
    color: var(--text-strong);
  }
  .img-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 6px;
  }
  .img-thumb {
    padding: 0;
    border: 1px solid var(--border);
    background: var(--bg-well);
    border-radius: 10px;
    overflow: hidden;
    cursor: zoom-in;
    max-width: 380px;
    transition:
      border-color 0.16s var(--ease),
      transform 0.16s var(--ease);
  }
  .img-thumb:hover {
    border-color: var(--border-strong);
  }
  .img-thumb img {
    display: block;
    max-width: 100%;
    max-height: 320px;
    object-fit: contain;
    transition: transform 0.22s var(--ease);
  }
  .img-thumb:hover img {
    transform: scale(1.02);
  }

  /* system lines / cards */
  .sys-line {
    text-align: center;
    color: var(--text-4);
    font-size: 12.5px;
    padding: 8px 12px;
    line-height: 1.4;
    user-select: text;
  }
  .sys-line.error {
    color: var(--danger);
  }
  .sys-line.fresh {
    animation: msgIn 0.18s var(--ease) both;
  }
  .sys-card {
    padding: 10px 0;
    animation: msgIn 0.18s var(--ease) both;
  }
  .embed {
    background: var(--bg-surface);
    border-left: 3px solid var(--border-strong);
    border-radius: 6px;
    max-width: 780px;
    overflow: hidden;
  }
  .sys-card .sys-embed {
    margin: 0;
  }
  .sys-card .embed-head.static {
    display: flex;
    align-items: center;
    min-height: 38px;
    padding: 8px 12px;
    font-size: 13px;
  }
  .sys-card .sys-toggle {
    width: 100%;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 8px;
    min-height: 38px;
    padding: 8px 12px;
    background: none;
    border: none;
    color: inherit;
    font: inherit;
    font-size: 13px;
    text-align: left;
    cursor: pointer;
  }
  .sys-card .sys-toggle .chev {
    display: inline-flex;
    flex: none;
    color: var(--text-4);
    transition: transform 0.2s var(--ease);
  }
  .sys-card .sys-toggle .chev.open {
    transform: rotate(90deg);
  }
  .sys-card .sys-toggle:hover .embed-title,
  .sys-card .sys-toggle:hover .sys-toggle-hint {
    color: var(--text-strong);
  }
  .sys-card .sys-meta {
    font-size: 12px;
    color: var(--text-3);
    font-variant-numeric: tabular-nums;
  }
  .sys-card .sys-toggle-hint {
    margin-left: auto;
    font-size: 11.5px;
    color: var(--text-4);
    white-space: nowrap;
  }
  .sys-card .sys-md {
    padding: 2px 14px 12px;
    border-top: 1px solid var(--border);
    max-height: 420px;
    overflow: auto;
  }
  .sys-card .sys-md .md {
    font-size: 13px;
    padding-top: 8px;
  }
  .sys-card .embed-title {
    font-weight: 650;
    color: var(--text);
  }
  .sys-pre {
    margin: 0;
    padding: 0 14px 12px;
    font-family: var(--mono);
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--text-2);
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 340px;
    overflow: auto;
    user-select: text;
    cursor: text;
  }
  .sys-card.error .embed {
    border-left-color: var(--danger);
  }

  /* bash embed */
  .bash-embed {
    margin-top: 6px;
  }
  .bash-embed .embed-head {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 8px 12px 8px 8px;
    text-align: left;
    color: var(--text-2);
    font-size: 13px;
    min-height: 40px;
  }
  .bash-embed .embed-head:hover {
    background: color-mix(in srgb, var(--text-strong) 4%, transparent);
  }
  .bash-embed .chev {
    display: inline-flex;
    flex: none;
    color: var(--text-4);
    transition: transform 0.2s var(--ease);
  }
  .bash-embed .chev.open {
    transform: rotate(90deg);
  }
  .bash-embed .embed-title {
    font-weight: 650;
    color: var(--text);
    flex: none;
  }
  .bash-embed .embed-detail {
    font-family: var(--mono);
    font-size: 12px;
    color: var(--text-3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex: 1;
    min-width: 0;
  }
  .bash-embed .embed-status {
    margin-left: auto;
    color: var(--text-4);
    font-size: 12px;
    flex: none;
  }
  .bash-embed .collapse {
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows 0.24s var(--ease);
  }
  .bash-embed .collapse.open {
    grid-template-rows: 1fr;
  }
  .bash-embed .collapse-inner {
    overflow: hidden;
    min-height: 0;
  }
  .bash-embed .embed-body {
    padding: 2px 14px 12px 30px;
  }
  .bash-embed .tool-pre {
    margin: 0;
    font-family: var(--mono);
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--text-2);
    background: var(--bg-well);
    border: 1px solid var(--border-soft);
    border-radius: 6px;
    padding: 9px 11px;
    max-height: 280px;
    overflow: auto;
    white-space: pre-wrap;
    word-break: break-word;
    user-select: text;
  }
</style>
