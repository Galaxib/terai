<script lang="ts">
  import { tick } from 'svelte';
  import { fade, fly, scale } from 'svelte/transition';
  import { Send, Square, Plus, X, Image as ImageIcon, Reply, Clock } from '@lucide/svelte';
  import { app } from '../state.svelte';
  import { sendMessage, abortRun, runBuiltin } from '../session';
  import { buildPalette, type PaletteOption } from '../commands';
  import { filesToAttachments, type Attachment } from '../images';
  import type { ImageContent } from '../types';

  const ROW_H = 46;

  let attachments = $state<Attachment[]>([]);
  let inputEl: HTMLTextAreaElement;
  let fileEl: HTMLInputElement;
  let paletteListEl: HTMLDivElement;
  let paletteDismissed = $state(false);
  let selected = $state(0);
  let sending = $state(false);
  let dragDepth = 0;

  let query = $derived(app.composerText.slice(1));
  let paletteOpen = $derived(
    app.composerText.startsWith('/') &&
      !/\s/.test(app.composerText) &&
      attachments.length === 0 &&
      !paletteDismissed,
  );
  let options = $derived(paletteOpen ? buildPalette(query, app.commands) : []);
  let queueCount = $derived((app.queue.steering?.length ?? 0) + (app.queue.followUp?.length ?? 0));

  let placeholder = $derived(
    app.isStreaming
      ? `Message @${app.assistantName} — Enter queues while replying`
      : `Message @${app.assistantName}`,
  );

  // reset palette highlighting when the typed query changes
  $effect(() => {
    void query;
    selected = 0;
  });

  // typing again re-opens a dismissed palette
  $effect(() => {
    void app.composerText;
    paletteDismissed = false;
  });

  $effect(() => {
    if (selected >= options.length) selected = 0;
  });

  // keep selected palette row in view
  $effect(() => {
    const idx = selected;
    if (!paletteOpen || options.length === 0) return;
    void tick().then(() => {
      const el = paletteListEl?.querySelector(`[data-idx="${idx}"]`);
      if (el && typeof (el as HTMLElement).scrollIntoView === 'function') {
        (el as HTMLElement).scrollIntoView({ block: 'nearest' });
      }
    });
  });

  // autosize textarea whenever the text changes (typed or programmatic)
  $effect(() => {
    void app.composerText;
    resize();
  });

  // focus requests from other components (reply, fork, extension set_editor_text)
  let lastFocusRev = 0;
  $effect(() => {
    const rev = app.composerFocusRev;
    if (rev !== lastFocusRev) {
      lastFocusRev = rev;
      void tick().then(() => {
        inputEl?.focus();
        moveCaretToEnd();
      });
    }
  });

  function resize() {
    if (!inputEl) return;
    inputEl.style.height = 'auto';
    inputEl.style.height = `${Math.min(inputEl.scrollHeight, 200)}px`;
  }

  function moveCaretToEnd() {
    if (!inputEl) return;
    const len = inputEl.value.length;
    inputEl.setSelectionRange(len, len);
  }

  async function applyOption(opt: PaletteOption) {
    if (opt.builtin) {
      if (opt.insertOnly) {
        app.composerText = `/${opt.name} `;
        paletteDismissed = true;
        await tick();
        inputEl?.focus();
        moveCaretToEnd();
      } else {
        app.composerText = '';
        paletteDismissed = false;
        await runBuiltin(opt.builtin.name, '');
        inputEl?.focus();
      }
    } else {
      app.composerText = `/${opt.name} `;
      paletteDismissed = true;
      await tick();
      inputEl?.focus();
      moveCaretToEnd();
    }
  }

  async function completeOption(opt: PaletteOption) {
    // Always append a space so the palette closes after completion.
    const space = ' ';
    app.composerText = `/${opt.name}${space}`;
    paletteDismissed = true;
    await tick();
    inputEl?.focus();
    moveCaretToEnd();
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.isComposing) return;

    if (paletteOpen && options.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        selected = (selected + 1) % options.length;
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        selected = (selected - 1 + options.length) % options.length;
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        void completeOption(options[selected]);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        void applyOption(options[selected]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        paletteDismissed = true;
        return;
      }
    }

    if (e.key === 'Escape') {
      if (paletteOpen) {
        paletteDismissed = true;
      } else if (app.isStreaming) {
        e.preventDefault();
        void abortRun();
      }
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  }

  async function submit() {
    if (sending) return;
    const raw = app.composerText;
    const imgs: ImageContent[] = attachments.map((a) => ({ type: 'image', data: a.data, mimeType: a.mimeType }));
    if (!raw.trim() && imgs.length === 0) return;

    const submittedText = raw;
    const submittedIds = new Set(attachments.map((a) => a.id));
    const submittedAttachments = [...attachments];
    sending = true;
    try {
      const ok = await sendMessage(raw, imgs);
      if (ok) {
        // Only clear what was actually submitted; keep anything typed/attached while sending.
        if (app.composerText === submittedText) app.composerText = '';
        for (const a of submittedAttachments) if (a.previewUrl.startsWith('blob:')) URL.revokeObjectURL(a.previewUrl);
        attachments = attachments.filter((a) => !submittedIds.has(a.id));
        paletteDismissed = false;
        selected = 0;
        await tick();
        resize();
      }
    } finally {
      sending = false;
      inputEl?.focus();
    }
  }

  async function addFiles(files: File[]) {
    if (!files.length) return;
    const imageFiles = files.filter((f) => f.type.startsWith('image/'));
    if (!imageFiles.length) {
      app.toast('Only images can be attached');
      return;
    }
    const atts = await filesToAttachments(imageFiles);
    if (atts.length) {
      attachments = [...attachments, ...atts];
      inputEl?.focus();
    } else {
      app.toast('Could not read those images');
    }
  }

  function onFilePick(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (files.length) void addFiles(files);
  }

  function removeAttachment(id: string) {
    const target = attachments.find((a) => a.id === id);
    if (target?.previewUrl.startsWith('blob:')) URL.revokeObjectURL(target.previewUrl);
    attachments = attachments.filter((a) => a.id !== id);
  }

  function onWindowPaste(e: ClipboardEvent) {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length) {
      e.preventDefault();
      void addFiles(files);
    }
  }

  function hasFiles(e: DragEvent): boolean {
    const types = e.dataTransfer?.types;
    if (!types) return false;
    return Array.from(types).includes('Files');
  }

  function onDragEnter(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    app.dragging = true;
  }

  function onDragOver(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  }

  function onDragLeave(e: DragEvent) {
    // dragleave sometimes fires with an empty types list (leaving the window), so
    // always decrement the depth counter instead of trusting hasFiles().
    if (dragDepth === 0 && !hasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) app.dragging = false;
  }

  function onDrop(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    app.dragging = false;
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length) void addFiles(files);
  }
</script>

<svelte:window
  onpaste={onWindowPaste}
  ondragenter={onDragEnter}
  ondragover={onDragOver}
  ondragleave={onDragLeave}
  ondrop={onDrop}
/>

<div class="composer-area">
  {#if paletteOpen && options.length > 0}
    <div class="palette" style="--row:{ROW_H}px">
      <div class="palette-highlight" style="transform: translateY({selected * ROW_H}px)"></div>
      <div class="palette-list" bind:this={paletteListEl}>
        {#each options as opt, i (opt.key)}
          <button
            class="palette-row"
            class:selected={i === selected}
            data-idx={i}
            onmouseenter={() => (selected = i)}
            onclick={() => applyOption(opt)}
            type="button"
          >
            <span class="p-name">/{opt.name}</span>
            {#if opt.argHint}<span class="p-hint">{opt.argHint}</span>{/if}
            <span class="p-desc">{opt.description}</span>
            <span class="p-tag">{opt.tag}</span>
          </button>
        {/each}
      </div>
    </div>
  {/if}

  {#if queueCount > 0}
    <div class="queue-line" transition:fly={{ y: 6, duration: 160 }}>
      <Clock size={12} />
      <span>{queueCount} queued — will send after the current reply</span>
    </div>
  {/if}

  <div class="composer-card" class:streaming={app.isStreaming}>
    {#if app.replyTo}
      <div class="reply-bar" transition:fly={{ y: 5, duration: 150 }}>
        <Reply size={13} />
        <span class="reply-text">Replying to <b>{app.replyTo.author}</b>: {app.replyTo.text}</span>
        <button class="reply-close" onclick={() => (app.replyTo = null)} title="Cancel reply" aria-label="Cancel reply">
          <X size={13} />
        </button>
      </div>
    {/if}

    {#if attachments.length}
      <div class="attach-strip">
        {#each attachments as a (a.id)}
          <div class="attach-thumb" transition:scale={{ start: 0.9, duration: 140 }}>
            <img src={a.previewUrl} alt={a.name} />
            <button
              class="attach-remove"
              onclick={() => removeAttachment(a.id)}
              title="Remove image"
              aria-label="Remove image"
            >
              <X size={11} />
            </button>
          </div>
        {/each}
      </div>
    {/if}

    <div class="composer-row">
      <button class="attach-btn" onclick={() => fileEl?.click()} title="Attach images" aria-label="Attach images" type="button">
        <Plus size={20} />
      </button>
      <input
        bind:this={fileEl}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        hidden
        onchange={onFilePick}
      />

      <textarea
        bind:this={inputEl}
        bind:value={app.composerText}
        onkeydown={onKeydown}
        rows="1"
        placeholder={placeholder}
        spellcheck="false"
        autocomplete="off"
        aria-label="Message"
      ></textarea>

      {#if app.isStreaming}
        <button class="send-btn stop" onclick={() => abortRun()} title="Stop (Esc)" aria-label="Stop reply" type="button">
          <Square size={13} fill="currentColor" />
        </button>
      {:else}
        <button
          class="send-btn"
          class:ready={!!app.composerText.trim() || attachments.length > 0}
          onclick={submit}
          disabled={sending || (!app.composerText.trim() && attachments.length === 0)}
          title="Send (Enter)"
          aria-label="Send message"
          type="button"
        >
          <Send size={17} />
        </button>
      {/if}
    </div>
  </div>
</div>

{#if app.dragging}
  <div class="drop-overlay" transition:fade={{ duration: 140 }}>
    <div class="drop-card">
      <ImageIcon size={28} />
      <div class="drop-title">Drop images to attach</div>
      <div class="drop-sub">They will be shared with {app.assistantName} in your next message</div>
    </div>
  </div>
{/if}

<style>
  .composer-area {
    position: relative;
    width: 100%;
    max-width: 880px;
    margin: 0 auto;
    padding: 2px 24px 18px;
    flex: none;
    z-index: 12;
  }

  /* ---------- palette ---------- */
  .palette {
    position: absolute;
    left: 24px;
    right: 24px;
    bottom: calc(100% + 2px);
    background: var(--bg-overlay);
    border: 1px solid var(--border);
    border-radius: 11px;
    box-shadow: 0 18px 50px var(--shadow);
    padding: 4px;
    z-index: 30;
    animation: menuIn 0.15s var(--ease) both;
    overflow: hidden;
  }
  .palette-list {
    position: relative;
    max-height: 322px;
    overflow-y: auto;
    z-index: 1;
  }
  .palette-highlight {
    position: absolute;
    left: 4px;
    right: 4px;
    top: 4px;
    height: 44px;
    margin-top: 1px;
    border-radius: 8px;
    background: var(--bg-active);
    z-index: 0;
    transition: transform 0.13s var(--ease);
    will-change: transform;
    pointer-events: none;
  }
  .palette-row {
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    height: 46px;
    padding: 0 12px;
    text-align: left;
    border-radius: 8px;
    flex: none;
  }
  .p-name {
    font-family: var(--mono);
    font-size: 13px;
    font-weight: 650;
    color: var(--text-strong);
    flex: none;
  }
  .p-hint {
    font-family: var(--mono);
    font-size: 11.5px;
    color: var(--text-4);
    flex: none;
  }
  .p-desc {
    flex: 1;
    min-width: 0;
    font-size: 12.5px;
    color: var(--text-3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .p-tag {
    flex: none;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--text-4);
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 2px 5px;
    background: var(--bg-raised);
  }

  /* ---------- queue / reply ---------- */
  .queue-line {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--text-4);
    padding: 0 6px 6px;
  }

  .composer-card {
    background: var(--bg-surface);
    border: 1px solid var(--border);
    border-radius: 11px;
    padding: 6px 8px;
    transition:
      border-color 0.18s var(--ease),
      box-shadow 0.18s var(--ease),
      background-color 0.18s var(--ease);
  }
  .composer-card:focus-within {
    border-color: var(--border-focus);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--text-strong) 4%, transparent);
  }

  .reply-bar {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 12px;
    color: var(--text-3);
    padding: 2px 4px 6px 4px;
    border-bottom: 1px solid var(--border-soft);
    margin-bottom: 4px;
  }
  .reply-text {
    flex: 1;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .reply-text b {
    color: var(--text);
    font-weight: 650;
  }
  .reply-close {
    width: 22px;
    height: 22px;
    display: grid;
    place-items: center;
    border-radius: 5px;
    color: var(--text-4);
    flex: none;
    transition:
      background-color 0.14s var(--ease),
      color 0.14s var(--ease);
  }
  .reply-close:hover {
    background: var(--bg-active);
    color: var(--text-strong);
  }

  .attach-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding: 4px 4px 8px;
  }
  .attach-thumb {
    position: relative;
    width: 62px;
    height: 62px;
    border-radius: 8px;
    overflow: hidden;
    border: 1px solid var(--border);
    background: var(--bg-well);
    flex: none;
  }
  .attach-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    transition: transform 0.2s var(--ease);
  }
  .attach-thumb:hover img {
    transform: scale(1.05);
  }
  .attach-remove {
    position: absolute;
    top: 3px;
    right: 3px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: rgba(12, 12, 14, 0.82);
    color: #ffffff;
    border: 1px solid color-mix(in srgb, var(--text-strong) 20%, transparent);
    transition:
      background-color 0.14s var(--ease),
      transform 0.14s var(--ease);
  }
  .attach-remove:hover {
    background: #000;
    transform: scale(1.08);
  }

  .composer-row {
    display: flex;
    align-items: flex-end;
    gap: 6px;
  }
  .attach-btn {
    width: 34px;
    height: 34px;
    flex: none;
    display: grid;
    place-items: center;
    border-radius: 8px;
    color: var(--text-3);
    transition:
      background-color 0.15s var(--ease),
      color 0.15s var(--ease),
      transform 0.15s var(--ease);
  }
  .attach-btn:hover {
    background: var(--bg-active);
    color: var(--text-strong);
  }
  .attach-btn:active {
    transform: scale(0.92);
  }

  textarea {
    flex: 1;
    min-width: 0;
    resize: none;
    border: none;
    background: transparent;
    outline: none;
    color: var(--text);
    font-size: 15px;
    line-height: 1.45;
    padding: 7px 4px;
    max-height: 200px;
    overflow-y: auto;
    min-height: 34px;
  }
  textarea::placeholder {
    color: var(--text-4);
  }

  .send-btn {
    width: 34px;
    height: 34px;
    flex: none;
    display: grid;
    place-items: center;
    border-radius: 9px;
    background: var(--bg-raised);
    color: var(--text-4);
    transition:
      background-color 0.16s var(--ease),
      color 0.16s var(--ease),
      transform 0.16s var(--ease);
  }
  .send-btn.ready {
    background: var(--accent);
    color: var(--accent-fg);
  }
  .send-btn.ready:hover {
    transform: translateY(-1px) scale(1.03);
    background: var(--accent-hover);
  }
  .send-btn.ready:active {
    transform: scale(0.93);
  }
  .send-btn:disabled {
    cursor: default;
  }
  .send-btn.stop {
    background: var(--accent);
    color: var(--accent-fg);
  }
  .send-btn.stop:hover {
    transform: scale(1.04);
  }
  .send-btn.stop:active {
    transform: scale(0.93);
  }

  /* ---------- drop overlay ---------- */
  .drop-overlay {
    position: fixed;
    inset: 10px;
    z-index: 85;
    background: var(--drop-overlay);
    backdrop-filter: blur(3px);
    border: 2px dashed rgba(255, 255, 255, 0.34);
    border-radius: 14px;
    display: grid;
    place-items: center;
    pointer-events: none;
  }
  .drop-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    color: #ffffff;
    animation: popIn 0.18s var(--ease) both;
  }
  .drop-title {
    font-size: 17px;
    font-weight: 650;
  }
  .drop-sub {
    font-size: 13px;
    color: rgba(255, 255, 255, 0.68);
  }
</style>
