<script lang="ts">
  import {
    ChevronRight,
    FileText,
    FilePen,
    FilePlus,
    Terminal,
    Search,
    FolderOpen,
    Code,
    Wrench,
  } from '@lucide/svelte';
  import { app } from '../state.svelte';
  import ProcessingIcon from './icons/ProcessingIcon.svelte';
  import { imageSrc } from '../images';
  import type { FeedToolItem } from '../feed';

  let { item }: { item: FeedToolItem } = $props();

  let open = $state(false);
  let prevStatus: string | undefined;
  $effect(() => {
    const s = item.status;
    if (prevStatus !== undefined && s === 'error' && prevStatus !== 'error') open = true;
    prevStatus = s;
  });

  const ICONS: Record<string, any> = {
    read: FileText,
    edit: FilePen,
    write: FilePlus,
    bash: Terminal,
    powershell: Terminal,
    grep: Search,
    find: FolderOpen,
    ls: FolderOpen,
    codemode: Code,
  };

  let info = $derived(describe(item.name, item.args));
  let Icon = $derived(ICONS[item.name] ?? Wrench);

  function describe(name: string, args: any): { label: string; detail: string } {
    const a = args ?? {};
    switch (name) {
      case 'read':
        return { label: 'Read', detail: String(a.path ?? a.file_path ?? '') };
      case 'edit':
        return { label: 'Edit', detail: String(a.path ?? a.file_path ?? '') };
      case 'write':
        return { label: 'Write', detail: String(a.path ?? a.file_path ?? '') };
      case 'bash':
        return { label: 'Run', detail: String(a.command ?? '') };
      case 'powershell':
        return { label: 'PowerShell', detail: String(a.command ?? '') };
      case 'grep':
        return { label: 'Search', detail: [a.pattern, a.path].filter(Boolean).join(' · ') };
      case 'find':
        return { label: 'Find', detail: [a.pattern ?? a.glob, a.path].filter(Boolean).join(' · ') };
      case 'ls':
        return { label: 'List', detail: String(a.path ?? '') };
      case 'codemode':
        return { label: 'Script', detail: 'sandboxed JS' };
      default:
        return { label: name, detail: '' };
    }
  }

  let resultText = $derived(
    (item.content ?? [])
      .filter((c: any) => c && c.type === 'text' && typeof c.text === 'string')
      .map((c: any) => c.text)
      .join('\n')
      .trim(),
  );
  let resultImages = $derived(
    (item.content ?? []).filter((c: any) => c && c.type === 'image' && c.data && c.mimeType),
  );
  let argsText = $derived(
    item.args && typeof item.args === 'object' && Object.keys(item.args).length > 0
      ? JSON.stringify(item.args, null, 2)
      : '',
  );
  let showArgs = $derived(
    !!argsText && !['read', 'edit', 'write', 'bash', 'powershell', 'grep', 'find', 'ls'].includes(item.name),
  );

  let durationLabel = $derived.by(() => {
    if (typeof item.durationMs !== 'number') return '';
    return item.durationMs < 1000 ? `${Math.max(1, Math.round(item.durationMs))}ms` : `${(item.durationMs / 1000).toFixed(1)}s`;
  });

  let statusLabel = $derived(
    item.status === 'pending'
      ? 'Preparing'
      : item.status === 'running'
        ? 'Running'
        : item.status === 'error'
          ? durationLabel
            ? `Failed · ${durationLabel}`
            : 'Failed'
          : durationLabel,
  );

  let hasBody = $derived(item.status !== 'pending' && (!!resultText || resultImages.length > 0 || showArgs || item.status === 'running'));
</script>

<div class="embed tool" class:error={item.status === 'error'} class:running={item.status === 'running'}>
  <button class="embed-head" onclick={() => (open = !open)} aria-expanded={open}>
    <span class="chev" class:open={open}><ChevronRight size={14} /></span>
    <span class="tool-icon"><Icon size={15} /></span>
    <span class="embed-title">{info.label}</span>
    {#if info.detail}
      <span class="embed-detail">{info.detail}</span>
    {/if}
    <span class="embed-status">
      {#if item.status === 'running'}
        <ProcessingIcon size={13} />
      {/if}
      {#if statusLabel}<span class="status-text">{statusLabel}</span>{/if}
    </span>
  </button>

  {#if hasBody}
    <div class="collapse" class:open>
      <div class="collapse-inner">
        <div class="embed-body">
          {#if showArgs && item.status !== 'running'}
            <pre class="tool-pre args">{argsText}</pre>
          {/if}
          {#if resultText}
            <pre class="tool-pre">{resultText}</pre>
          {:else if item.status === 'running'}
            <div class="tool-wait">Waiting for output…</div>
          {/if}
          {#if resultImages.length}
            <div class="tool-images">
              {#each resultImages as img, i (i)}
                <button class="img-thumb small" onclick={() => (app.lightbox = { src: imageSrc(img), alt: '' })} title="Open image">
                  <img src={imageSrc(img)} alt="" loading="lazy" />
                </button>
              {/each}
            </div>
          {/if}
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .embed {
    margin-top: 6px;
    background: var(--bg-surface);
    border-left: 3px solid var(--border-strong);
    border-radius: 6px;
    max-width: 780px;
    overflow: hidden;
    transition: border-color 0.2s var(--ease), background-color 0.2s var(--ease);
  }
  .embed.running {
    border-left-color: color-mix(in srgb, var(--run-accent) 70%, var(--border-strong));
    background: color-mix(in srgb, var(--run-accent) 5%, var(--bg-surface));
    opacity: 0.92;
  }
  .embed.error {
    border-left-color: var(--danger);
    background: var(--bg-raised);
  }
  .embed-head {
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
  .embed-head:hover {
    background: color-mix(in srgb, var(--text-strong) 4%, transparent);
  }
  .chev {
    display: inline-flex;
    flex: none;
    color: var(--text-4);
    transition: transform 0.2s var(--ease);
  }
  .chev.open {
    transform: rotate(90deg);
  }
  .tool-icon {
    display: grid;
    place-items: center;
    color: var(--text-3);
    flex: none;
  }
  .embed-title {
    font-weight: 650;
    color: var(--text);
    flex: none;
  }
  .embed-detail {
    font-family: var(--mono);
    font-size: 12px;
    color: var(--text-3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex: 1;
    min-width: 0;
  }
  .embed-status {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--text-4);
    font-size: 12px;
    flex: none;
  }
  .embed.running .embed-status {
    color: color-mix(in srgb, var(--run-accent) 60%, var(--text-2));
  }
  .embed.error .embed-status {
    color: var(--danger);
  }
  .mini-spinner {
    width: 11px;
    height: 11px;
    border-radius: 50%;
    border: 1.5px solid color-mix(in srgb, var(--text-strong) 20%, transparent);
    border-top-color: var(--text-strong);
    animation: spin 0.7s linear infinite;
  }
  .collapse {
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows 0.24s var(--ease);
  }
  .collapse.open {
    grid-template-rows: 1fr;
  }
  .collapse-inner {
    overflow: hidden;
    min-height: 0;
  }
  .embed-body {
    padding: 2px 14px 12px 30px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .tool-pre {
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
    cursor: text;
  }
  .tool-pre.args {
    color: var(--text-3);
    max-height: 140px;
  }
  .tool-wait {
    font-size: 12.5px;
    color: var(--text-4);
    font-style: italic;
  }
  .tool-images {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .img-thumb {
    padding: 0;
    border: 1px solid var(--border);
    background: var(--bg-well);
    border-radius: 8px;
    overflow: hidden;
    cursor: zoom-in;
    max-width: 100%;
    transition: border-color 0.16s var(--ease);
  }
  .img-thumb:hover {
    border-color: var(--border-strong);
  }
  .img-thumb.small {
    max-width: 220px;
  }
  .img-thumb img {
    display: block;
    max-width: 100%;
    max-height: 240px;
    object-fit: contain;
    transition: transform 0.2s var(--ease);
  }
  .img-thumb:hover img {
    transform: scale(1.02);
  }
</style>
