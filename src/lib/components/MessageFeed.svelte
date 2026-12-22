<script lang="ts">
  import { tick } from 'svelte';
  import { fly, fade } from 'svelte/transition';
  import { ChevronDown, RotateCw, FolderOpen, Eye, EyeOff } from '@lucide/svelte';
  import Avatar from './Avatar.svelte';
  import MessageRow from './MessageRow.svelte';
  import { app } from '../state.svelte';
  import { buildRows } from '../feed';
  import { reconnect, changeWorkspaceDialog, signInToPi } from '../session';
  import ThinkingIcon from './icons/ThinkingIcon.svelte';
  import ProcessingIcon from './icons/ProcessingIcon.svelte';

  let feedEl: HTMLDivElement;
  let feedInnerEl: HTMLDivElement;
  let showBtnEl: HTMLButtonElement | undefined;
  let following = $state(true);
  let showJump = $state(false);
  let lastPin = -1;
  let lastLoaded = -1;
  let lastAutoScroll = 0;
  let lastUserIntent = 0;
  let pointerHeld = false;

  let rows = $derived(
    buildRows({
      messages: app.messages,
      draft: app.draft,
      toolExec: app.toolExec,
      notes: app.notes,
      loadedAt: app.loadedAt,
    }),
  );

  let streamingHasContent = $derived(
    !!app.draft &&
      Array.isArray(app.draft.content) &&
      app.draft.content.some(
        (b: any) =>
          (b?.type === 'text' && String(b.text ?? '').trim().length > 0) ||
          (b?.type === 'thinking' && String(b.thinking ?? '').trim().length > 0),
      ),
  );

  // No authenticated provider/model yet (fresh PC before the first `pi auth login`).
  let needsSignIn = $derived(
    app.connected &&
      !app.connectionError &&
      (app.models.length === 0 ||
        !app.model ||
        app.model.provider === 'unknown' ||
        app.model.id === 'unknown'),
  );

  let hasLiveThinking = $derived(
    rows.some(
      (r) =>
        r.type === 'item' &&
        r.item.kind === 'assistant' &&
        !!r.item.streaming &&
        r.item.thinking.length > 0,
    ),
  );
  let showTyping = $derived(
    !!app.retryNote || app.isCompacting || (app.isStreaming && !streamingHasContent && !hasLiveThinking),
  );
  let runningTool = $derived.by(() => {
    const list = Object.values(app.toolExec || {}).filter((x: any) => x && x.status === 'running') as any[];
    return list.length ? list[list.length - 1] : null;
  });
  let processingBusy = $derived(!!app.retryNote || app.isCompacting || !!runningTool);
  let typingLabel = $derived(
    app.retryNote
      ? app.retryNote
      : app.isCompacting
        ? 'Compacting context…'
        : runningTool
          ? runningTool.name === 'bash'
            ? 'Running command…'
            : `Running ${runningTool.name || 'tool'}…`
          : 'Thinking…',
  );

  function markUserIntent() {
    lastUserIntent = performance.now();
  }
  function onFeedPointerDown() {
    pointerHeld = true;
  }
  function onFeedPointerMove() {
    if (pointerHeld) markUserIntent();
  }
  function onWindowPointerUp() {
    pointerHeld = false;
  }
  function onWindowKeydown(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) markUserIntent();
  }

  function stickToBottom() {
    if (!feedEl) return;
    lastAutoScroll = performance.now();
    feedEl.scrollTop = feedEl.scrollHeight;
    requestAnimationFrame(() => {
      if (!feedEl || !following) return;
      const target = feedEl.scrollHeight - feedEl.clientHeight;
      if (Math.abs(feedEl.scrollTop - target) > 1) {
        lastAutoScroll = performance.now();
        feedEl.scrollTop = feedEl.scrollHeight;
      }
    });
  }

  function onScroll() {
    if (!feedEl) return;
    const dist = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight;
    const now = performance.now();
    if (dist <= 40) {
      if (!following) following = true;
      showJump = false;
      return;
    }
    const userCaused = pointerHeld || now - lastUserIntent < 300;
    if (userCaused) {
      if (following) following = false;
      showJump = true;
      return;
    }
    // Content grew (e.g. live thinking block) while following: stay pinned.
    if (following && now - lastAutoScroll > 60) stickToBottom();
  }

  // New session / explicit pin request: resume following and jump to the bottom.
  $effect(() => {
    const pin = app.pinBottomRev;
    const loaded = app.loadedAt;
    if (!feedEl) return;
    if (pin !== lastPin || loaded !== lastLoaded) {
      lastPin = pin;
      lastLoaded = loaded;
      following = true;
      showJump = false;
      void tick().then(() => stickToBottom());
    }
  });

  // Streaming events bump scrollRev; stay pinned while following.
  $effect(() => {
    void app.scrollRev;
    if (!feedEl) return;
    if (following) stickToBottom();
    else showJump = true;
  });

  // Any layout growth (thinking text, tool output, expanding details, images) keeps
  // the feed pinned to the bottom while following — even without a new event.
  $effect(() => {
    if (!feedEl || !feedInnerEl) return;
    const ro = new ResizeObserver(() => {
      if (following) stickToBottom();
    });
    ro.observe(feedInnerEl);
    ro.observe(feedEl);
    return () => ro.disconnect();
  });

  // When the feed gets hidden, move keyboard focus somewhere sensible (the reveal button).
  $effect(() => {
    if (app.messagesHidden) {
      void tick().then(() => {
        const active = document.activeElement;
        if (!active || active === document.body || (feedEl && feedEl.contains(active))) {
          showBtnEl?.focus({ preventScroll: true });
        }
      });
    }
  });

  function showMessages() {
    app.messagesHidden = false;
    app.focusComposer();
  }

  async function jumpToPresent() {
    following = true;
    showJump = false;
    await tick();
    stickToBottom();
  }
</script>

<svelte:window onpointerup={onWindowPointerUp} onkeydown={onWindowKeydown} />

<div class="feed-wrap">
  <div class="feed-viewport">
    <div class="feed-slide" class:hidden={app.messagesHidden} aria-hidden={app.messagesHidden ? 'true' : undefined} inert={app.messagesHidden || undefined}>
      <div
        class="feed"
        bind:this={feedEl}
        onscroll={onScroll}
        onwheel={markUserIntent}
        onpointerdown={onFeedPointerDown}
        onpointermove={onFeedPointerMove}
        ontouchmove={markUserIntent}
      >
        <div class="feed-inner" bind:this={feedInnerEl}>
      {#if app.connectionError}
        <div class="conn-error">
          <div class="conn-title">Not connected to pi</div>
          <div class="conn-msg">{app.connectionError}</div>
          <div class="conn-actions">
            <button class="btn" onclick={() => reconnect()}>
              <RotateCw size={14} /> Reconnect
            </button>
            <button class="btn ghost" onclick={() => changeWorkspaceDialog()}>
              <FolderOpen size={14} /> Choose folder…
            </button>
          </div>
          {#if app.stderrLines.length}
            <pre class="conn-log">{app.stderrLines.slice(-6).join('\n')}</pre>
          {/if}
        </div>
      {:else if app.connecting && rows.length === 0}
        <div class="feed-status"><span class="mini-spinner"></span> Connecting to pi…</div>
      {/if}

      {#if needsSignIn}
        <div class="signin-card">
          <div class="signin-avatar">
            <Avatar name={app.assistantName} image={app.settings.avatarDataUrl} size={48} />
          </div>
          <div class="signin-body">
            <div class="signin-title">Sign in to pi to start chatting</div>
            <div class="signin-msg">
              TerAI uses pi for its models. Sign in with your account in a browser or with an API key in the terminal window that opens, then press Refresh here.
            </div>
            <div class="signin-actions">
              <button class="btn" onclick={() => signInToPi()}>Sign in to pi…</button>
              <button class="btn ghost" onclick={() => reconnect()}><RotateCw size={14} /> Refresh</button>
            </div>
          </div>
        </div>
      {/if}

      {#if rows.length === 0 && !app.isStreaming && !app.connecting && !app.connectionError && !needsSignIn}
        <div class="dm-start">
          <Avatar name={app.assistantName} image={app.settings.avatarDataUrl} size={72} />
          <div class="dm-title">This is the beginning of your direct message history with {app.assistantName}.</div>
          <div class="dm-hint">
            Type <kbd>/</kbd> for options &nbsp;·&nbsp; drop, paste or attach photos to share them
          </div>
        </div>
      {/if}

      {#each rows as row (row.key)}
        {#if row.type === 'divider'}
          <div class="day-divider"><span>{row.label}</span></div>
        {:else}
          <MessageRow item={row.item} showHeader={row.showHeader} />
        {/if}
      {/each}

      {#if showTyping}
        <div class="typing-row" transition:fade={{ duration: 160 }}>
          {#if processingBusy}<ProcessingIcon size={19} />{:else}<ThinkingIcon size={19} />{/if}
          <span class="typing-text">{typingLabel}</span>
        </div>
      {/if}

        <div class="feed-bottom"></div>
        </div>
      </div>

      {#if showJump && !app.messagesHidden}
        <button class="jump-pill" onclick={jumpToPresent} in:fly={{ y: 8, duration: 170 }} out:fade={{ duration: 120 }}>
          Jump to present <ChevronDown size={14} />
        </button>
      {/if}
    </div>
  </div>

  {#if app.messagesHidden}
    <div class="hidden-state" transition:fade={{ duration: 180 }}>
      <div class="hidden-icon"><EyeOff size={26} /></div>
      <div class="hidden-title" role="status">Messages hidden</div>
      <div class="hidden-sub">
        Your conversation with {app.assistantName} is tucked away. Send a message or show them again anytime.
      </div>
      <button class="hidden-show" bind:this={showBtnEl} onclick={showMessages}><Eye size={15} /> Show messages</button>
    </div>
  {/if}
</div>

<style>
  .feed-wrap {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    overflow: hidden;
  }
  .feed-viewport {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
    overflow: hidden;
  }
  .feed-slide {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
    transform: translateX(0);
    opacity: 1;
    transition:
      transform 0.38s var(--ease),
      opacity 0.28s ease;
    will-change: transform, opacity;
  }
  .feed-slide.hidden {
    transform: translateX(-104%);
    opacity: 0;
    pointer-events: none;
  }
  .feed {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 6px 0 16px;
    scrollbar-gutter: stable;
  }
  .hidden-state {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 24px;
    gap: 4px;
  }
  .hidden-icon {
    width: 58px;
    height: 58px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--bg-surface);
    border: 1px solid var(--border);
    color: var(--text-3);
    margin-bottom: 10px;
  }
  .hidden-title {
    font-size: 16px;
    font-weight: 650;
    color: var(--text);
  }
  .hidden-sub {
    font-size: 13px;
    color: var(--text-4);
    max-width: 320px;
    line-height: 1.5;
    margin-bottom: 14px;
  }
  .hidden-show {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 36px;
    padding: 0 14px;
    border-radius: 8px;
    background: var(--accent);
    color: var(--accent-fg);
    font-size: 13.5px;
    font-weight: 600;
    transition:
      transform 0.15s var(--ease),
      background-color 0.15s var(--ease);
  }
  .hidden-show:hover {
    background: var(--accent-hover);
    transform: translateY(-1px);
  }
  .hidden-show:active {
    transform: scale(0.97);
  }
  .feed-inner {
    max-width: 880px;
    margin: 0 auto;
    padding: 10px 24px 6px;
  }
  .feed-bottom {
    height: 12px;
  }

  .day-divider {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 18px 0 8px;
    color: var(--text-4);
    font-size: 11.5px;
    font-weight: 600;
    letter-spacing: 0.02em;
    animation: fadeIn 0.2s var(--ease) both;
  }
  .day-divider::before,
  .day-divider::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--border);
  }
  .day-divider:first-of-type {
    margin-top: 6px;
  }

  .typing-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 0 2px 54px;
    height: 32px;
  }
  .typing-dots {
    display: inline-flex;
    align-items: flex-end;
    gap: 3px;
    height: 8px;
  }
  .typing-dots i {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--text-3);
    animation: dotBounce 1.15s infinite ease-in-out;
  }
  .typing-dots i:nth-child(2) {
    animation-delay: 0.14s;
  }
  .typing-dots i:nth-child(3) {
    animation-delay: 0.28s;
  }
  .typing-text {
    font-size: 13px;
    color: var(--text-3);
  }

  .dm-start {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    padding: 56px 24px 28px;
    animation: msgIn 0.28s var(--ease) both;
  }
  .dm-start :global(.avatar) {
    margin-bottom: 18px;
  }
  .dm-title {
    font-size: 16px;
    font-weight: 650;
    color: var(--text);
    max-width: 440px;
    margin-bottom: 8px;
  }
  .dm-hint {
    font-size: 13px;
    color: var(--text-4);
  }
  kbd {
    font-family: var(--mono);
    font-size: 12px;
    background: var(--bg-surface);
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 0 5px;
    color: var(--text-2);
  }

  .feed-status {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    color: var(--text-3);
    font-size: 13px;
    padding: 48px 0;
  }
  .mini-spinner {
    width: 13px;
    height: 13px;
    border-radius: 50%;
    border: 1.5px solid color-mix(in srgb, var(--text-strong) 20%, transparent);
    border-top-color: var(--accent);
    animation: spin 0.7s linear infinite;
    display: inline-block;
  }

  .signin-card {
    display: flex;
    align-items: flex-start;
    gap: 14px;
    margin: 18px 0 8px;
    padding: 16px 18px;
    background: var(--bg-surface);
    border: 1px solid var(--border);
    border-left: 3px solid var(--accent);
    border-radius: 8px;
    animation: msgIn 0.2s var(--ease) both;
  }
  .signin-avatar {
    flex: none;
    padding-top: 2px;
  }
  .signin-body {
    flex: 1;
    min-width: 0;
  }
  .signin-title {
    font-weight: 650;
    color: var(--text-strong);
    font-size: 14.5px;
    margin-bottom: 4px;
  }
  .signin-msg {
    color: var(--text-2);
    font-size: 13.5px;
    line-height: 1.5;
    margin-bottom: 12px;
  }
  .signin-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .conn-error {
    margin: 18px 0 8px;
    background: var(--bg-surface);
    border: 1px solid var(--border);
    border-left: 3px solid var(--danger);
    border-radius: 8px;
    padding: 14px 16px;
    animation: msgIn 0.2s var(--ease) both;
  }
  .conn-title {
    font-weight: 650;
    color: var(--text-strong);
    margin-bottom: 4px;
  }
  .conn-msg {
    color: var(--text-2);
    font-size: 13.5px;
    word-break: break-word;
    user-select: text;
  }
  .conn-actions {
    display: flex;
    gap: 8px;
    margin-top: 12px;
    flex-wrap: wrap;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--accent-fg);
    background: var(--accent);
    border-radius: 7px;
    padding: 7px 12px;
    transition:
      transform 0.14s var(--ease),
      opacity 0.14s var(--ease);
  }
  .btn:hover {
    transform: translateY(-1px);
  }
  .btn:active {
    transform: scale(0.97);
  }
  .btn.ghost {
    background: transparent;
    color: var(--text);
    border: 1px solid var(--border-strong);
  }
  .btn.ghost:hover {
    background: var(--bg-raised);
  }
  .conn-log {
    margin: 12px 0 0;
    padding: 9px 11px;
    background: var(--bg-well);
    border: 1px solid var(--border-soft);
    border-radius: 6px;
    font-family: var(--mono);
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--text-3);
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 130px;
    overflow: auto;
    user-select: text;
  }

  .jump-pill {
    position: absolute;
    bottom: 14px;
    left: 50%;
    transform: translateX(-50%);
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: var(--accent);
    color: var(--accent-fg);
    font-size: 12.5px;
    font-weight: 650;
    padding: 7px 13px;
    border-radius: 999px;
    box-shadow: 0 8px 24px var(--shadow);
    z-index: 6;
    transition:
      background-color 0.15s var(--ease),
      transform 0.15s var(--ease);
  }
  .jump-pill:hover {
    background: var(--accent-hover);
  }
</style>
