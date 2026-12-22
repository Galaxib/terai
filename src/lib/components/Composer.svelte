<script lang="ts">
  import { tick } from 'svelte';
  import { fade, fly, scale } from 'svelte/transition';
  import { Send, Square, Plus, X, FileText, Reply, Clock } from '@lucide/svelte';
  import { app } from '../state.svelte';
  import { sendMessage, abortRun, runBuiltin, fileSizeLabel } from '../session';
  import { buildPalette, type PaletteOption } from '../commands';
  import { filesToAttachments, type Attachment } from '../images';
  import {
    saveAttachment,
    saveAttachmentFromPath,
    listClipboardFiles,
    removeAttachment as removeStagedFile,
    type ClipboardFileInfo,
  } from '../pi';
  import type { ImageContent, PromptFileRef } from '../types';

  const ROW_H = 46;

  type PendingFile = { id: string; name: string; size: number; path: string };
  const MAX_FILE_BYTES = 80 * 1024 * 1024;

  let attachments = $state<Attachment[]>([]);
  let fileAttachments = $state<PendingFile[]>([]);
  let inputEl: HTMLTextAreaElement;
  let fileEl: HTMLInputElement;
  let paletteListEl: HTMLDivElement;
  let paletteDismissed = $state(false);
  let selected = $state(0);
  let sending = $state(false);
  let dragDepth = 0;

  function uid(): string {
    return crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  function errText(e: unknown): string {
    if (typeof e === 'string') return e;
    if (e && typeof e === 'object') {
      const msg = (e as any).message;
      if (typeof msg === 'string' && msg.trim()) return msg.trim();
    }
    return String(e ?? '').trim() || 'Unknown error';
  }

  function isTauriRuntime(): boolean {
    return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  }

  function arrayBufferToBase64(buf: ArrayBuffer): string {
    const bytes = new Uint8Array(buf);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
    }
    return btoa(binary);
  }

  let query = $derived(app.composerText.slice(1));
  let paletteOpen = $derived(
    app.composerText.startsWith('/') &&
      !/\s/.test(app.composerText) &&
      attachments.length === 0 &&
      fileAttachments.length === 0 &&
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
      } else if (app.isStreaming || app.isCompacting) {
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
    const fileRefs: PromptFileRef[] = fileAttachments.map((f) => ({ name: f.name, path: f.path, size: f.size }));
    if (!raw.trim() && imgs.length === 0 && fileRefs.length === 0) return;

    const submittedText = raw;
    const submittedIds = new Set(attachments.map((a) => a.id));
    const submittedAttachments = [...attachments];
    const submittedFileIds = new Set(fileAttachments.map((f) => f.id));
    sending = true;
    try {
      const ok = await sendMessage(raw, imgs, fileRefs);
      if (ok) {
        // Only clear what was actually submitted; keep anything typed/attached while sending.
        if (app.composerText === submittedText) app.composerText = '';
        for (const a of submittedAttachments) if (a.previewUrl.startsWith('blob:')) URL.revokeObjectURL(a.previewUrl);
        attachments = attachments.filter((a) => !submittedIds.has(a.id));
        fileAttachments = fileAttachments.filter((f) => !submittedFileIds.has(f.id));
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

  async function addFiles(files: File[], clipboardInfos: ClipboardFileInfo[] = []) {
    if (!files.length && !clipboardInfos.length) return;
    const newImages: Attachment[] = [];
    const newFiles: PendingFile[] = [];
    const usedNative = new Set<number>();
    const nativeErrors = new Map<string, string>();

    const matchNative = (name: string): ClipboardFileInfo | null => {
      if (!clipboardInfos.length) return null;
      for (let i = 0; i < clipboardInfos.length; i++) {
        if (!usedNative.has(i) && clipboardInfos[i].name === name) {
          usedNative.add(i);
          return clipboardInfos[i];
        }
      }
      return null;
    };

    const copyNative = async (info: ClipboardFileInfo, fallbackSize: number): Promise<PendingFile | null> => {
      try {
        const saved = await saveAttachmentFromPath(info.path);
        return { id: uid(), name: saved.name, size: saved.size ?? fallbackSize, path: saved.path };
      } catch (e) {
        nativeErrors.set(info.path, errText(e));
        return null;
      }
    };

    for (const f of files) {
      const label = f.name || 'file';
      const native = matchNative(label);
      if (f.type.startsWith('image/')) {
        try {
          const atts = await filesToAttachments([f]);
          if (atts.length) {
            newImages.push(atts[0]);
            continue;
          }
        } catch {
          /* fall through and save the original file instead */
        }
      }
      if (native) {
        if (native.isDir) {
          app.toast(`"${native.name || label}" is a folder — folders can't be attached`);
          continue;
        }
        const size = native.size || f.size;
        if (size > MAX_FILE_BYTES) {
          app.toast(`"${label}" is too large (max 80 MB)`);
          continue;
        }
        // Explorer-pasted files: copy straight from the real path in Rust.
        const copied = await copyNative(native, size);
        if (copied) {
          newFiles.push(copied);
          continue;
        }
        // Native copy failed (rare/virtual path) — try reading the browser File below.
      }
      if (f.size > MAX_FILE_BYTES) {
        app.toast(`"${label}" is too large (max 80 MB)`);
        continue;
      }
      try {
        const buf = await f.arrayBuffer();
        const saved = await saveAttachment(label, arrayBufferToBase64(buf));
        newFiles.push({ id: uid(), name: saved.name, size: saved.size ?? f.size, path: saved.path });
      } catch (e) {
        const reason = (native && nativeErrors.get(native.path)) || errText(e);
        app.toast(`Could not attach "${label}": ${reason}`);
      }
    }

    // Clipboard file-drop entries that WebView2 didn't surface as File objects.
    for (let i = 0; i < clipboardInfos.length; i++) {
      if (usedNative.has(i)) continue;
      const info = clipboardInfos[i];
      const label = info.name || 'file';
      if (info.isDir) {
        app.toast(`"${label}" is a folder — folders can't be attached`);
        continue;
      }
      if (info.size > MAX_FILE_BYTES) {
        app.toast(`"${label}" is too large (max 80 MB)`);
        continue;
      }
      const copied = await copyNative(info, info.size);
      if (copied) newFiles.push(copied);
      else app.toast(`Could not attach "${label}": ${nativeErrors.get(info.path) || 'Could not read file'}`);
    }

    if (newImages.length) attachments = [...attachments, ...newImages];
    if (newFiles.length) fileAttachments = [...fileAttachments, ...newFiles];
    if (newImages.length || newFiles.length) inputEl?.focus();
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

  function removeFileAttachment(id: string) {
    const target = fileAttachments.find((f) => f.id === id);
    fileAttachments = fileAttachments.filter((f) => f.id !== id);
    if (target) void removeStagedFile(target.path).catch(() => {});
  }

  function onWindowPaste(e: ClipboardEvent) {
    const dt = e.clipboardData;
    if (!dt) return;
    const seen = new Set<string>();
    const files: File[] = [];
    const addFile = (f: File | null) => {
      if (!f) return;
      const key = `${f.name}:${f.size}:${f.type}`;
      if (seen.has(key)) return;
      seen.add(key);
      files.push(f);
    };
    const list = Array.from(dt.files ?? []);
    if (list.length) {
      for (const f of list) addFile(f);
    } else {
      for (const item of Array.from(dt.items ?? [])) {
        if (item.kind === 'file') addFile(item.getAsFile());
      }
    }
    const types = Array.from(dt.types ?? []);
    if (!files.length && !types.includes('Files')) return;
    e.preventDefault();
    if (!isTauriRuntime()) {
      if (files.length) void addFiles(files);
      return;
    }
    // Screenshot/image clipboards don't need the OS file-list lookup. Everything else
    // may come from Explorer as CF_HDROP paths that WebView2 can't materialize reliably.
    const needsNativeLookup =
      files.length === 0 || files.some((f) => !(f.type.startsWith('image/') && f.size > 0));
    if (!needsNativeLookup) {
      void addFiles(files);
      return;
    }
    void (async () => {
      let infos: ClipboardFileInfo[] = [];
      try {
        infos = await listClipboardFiles();
      } catch {
        /* clipboard unavailable — fall back to the browser File objects */
      }
      if (files.length) void addFiles(files, infos);
      else if (infos.length) void addFiles([], infos);
    })();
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

    {#if fileAttachments.length}
      <div class="attach-files">
        {#each fileAttachments as f (f.id)}
          <div class="file-chip" transition:scale={{ start: 0.92, duration: 140 }}>
            <span class="file-ico"><FileText size={14} /></span>
            <span class="file-meta">
              <span class="file-name" title={f.path}>{f.name}</span>
              <span class="file-size">{fileSizeLabel(f.size)}</span>
            </span>
            <button
              class="file-remove"
              onclick={() => removeFileAttachment(f.id)}
              title="Remove file"
              aria-label="Remove file"
              type="button"
            >
              <X size={11} />
            </button>
          </div>
        {/each}
      </div>
    {/if}

    <div class="composer-row">
      <button class="attach-btn" onclick={() => fileEl?.click()} title="Attach files" aria-label="Attach files" type="button">
        <Plus size={20} />
      </button>
      <input
        bind:this={fileEl}
        type="file"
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
          class:ready={!!app.composerText.trim() || attachments.length > 0 || fileAttachments.length > 0}
          onclick={submit}
          disabled={sending || (!app.composerText.trim() && attachments.length === 0 && fileAttachments.length === 0)}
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
      <FileText size={28} />
      <div class="drop-title">Drop files to attach</div>
      <div class="drop-sub">Images are shared as pictures; any other file is saved and shared by path with {app.assistantName}</div>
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
  .attach-files {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 4px 4px 6px;
  }
  .file-chip {
    display: flex;
    align-items: center;
    gap: 8px;
    max-width: 260px;
    padding: 5px 6px 5px 7px;
    border-radius: 8px;
    background: var(--bg-well);
    border: 1px solid var(--border);
  }
  .file-ico {
    flex: none;
    width: 26px;
    height: 26px;
    display: grid;
    place-items: center;
    border-radius: 6px;
    background: var(--bg-raised);
    color: var(--text-2);
  }
  .file-meta {
    min-width: 0;
    display: flex;
    flex-direction: column;
    line-height: 1.25;
  }
  .file-name {
    font-size: 12px;
    font-weight: 600;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .file-size {
    font-size: 10.5px;
    color: var(--text-4);
  }
  .file-remove {
    flex: none;
    width: 20px;
    height: 20px;
    display: grid;
    place-items: center;
    border-radius: 5px;
    color: var(--text-4);
    transition:
      background-color 0.14s var(--ease),
      color 0.14s var(--ease);
  }
  .file-remove:hover {
    background: var(--bg-raised);
    color: var(--text-strong);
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
