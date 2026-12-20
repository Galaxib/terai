<script lang="ts">
  import { onMount, onDestroy, tick } from 'svelte';
  import { Scissors, Copy, ClipboardPaste, Pencil } from '@lucide/svelte';
  import TrashIcon from './icons/TrashIcon.svelte';
  import ArchiveIcon from './icons/ArchiveIcon.svelte';
  import type { CtxMenuItem } from '../types';

  let {
    x,
    y,
    items,
    onclose,
    minWidth = 190,
  }: { x: number; y: number; items: CtxMenuItem[]; onclose: () => void; minWidth?: number } = $props();

  let menuEl: HTMLDivElement | undefined;
  let previousFocus: HTMLElement | null = null;
  let posX = $state(x);
  let posY = $state(y);
  let placed = $state(false);
  let selectedId = $state<string | null>(null);

  function enabledItems(): CtxMenuItem[] {
    return items.filter((i) => !i.disabled);
  }

  function choose(item: CtxMenuItem) {
    if (item.disabled) return;
    onclose();
    item.onSelect();
  }

  function onWindowPointerDown(e: PointerEvent) {
    const t = e.target as Node | null;
    if (t && menuEl && menuEl.contains(t)) return;
    onclose();
  }

  function onWindowKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onclose();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const list = enabledItems();
      if (!list.length) return;
      e.preventDefault();
      e.stopPropagation();
      const cur = list.findIndex((i) => i.id === selectedId);
      let next: number;
      if (cur === -1) next = e.key === 'ArrowDown' ? 0 : list.length - 1;
      else next = e.key === 'ArrowDown' ? (cur + 1) % list.length : (cur - 1 + list.length) % list.length;
      selectedId = list[next].id;
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      if (!selectedId) return;
      const item = items.find((i) => i.id === selectedId && !i.disabled);
      if (item) {
        e.preventDefault();
        e.stopPropagation();
        choose(item);
      }
    }
  }

  function closeOnViewportChange() {
    onclose();
  }

  onMount(() => {
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    void (async () => {
      await tick();
      if (!menuEl) return;
      const r = menuEl.getBoundingClientRect();
      posX = Math.max(8, Math.min(x, window.innerWidth - r.width - 8));
      posY = Math.max(8, Math.min(y, window.innerHeight - r.height - 8));
      placed = true;
      menuEl.focus({ preventScroll: true });
    })();
    window.addEventListener('pointerdown', onWindowPointerDown, true);
    window.addEventListener('keydown', onWindowKeydown, true);
    window.addEventListener('resize', closeOnViewportChange);
    window.addEventListener('blur', closeOnViewportChange);
  });

  onDestroy(() => {
    window.removeEventListener('pointerdown', onWindowPointerDown, true);
    window.removeEventListener('keydown', onWindowKeydown, true);
    window.removeEventListener('resize', closeOnViewportChange);
    window.removeEventListener('blur', closeOnViewportChange);
    if (previousFocus && previousFocus.isConnected) {
      previousFocus.focus({ preventScroll: true });
    }
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="ctx"
  class:placed
  bind:this={menuEl}
  style="left:{posX}px;top:{posY}px;min-width:{minWidth}px"
  role="menu"
  tabindex="-1"
  oncontextmenu={(e) => {
    e.preventDefault();
    e.stopPropagation();
  }}
>
  {#each items as item (item.id)}
    {#if item.dividerBefore}
      <div class="ctx-sep" role="separator"></div>
    {/if}
    <button
      type="button"
      class="ctx-item"
      class:danger={item.danger}
      class:selected={selectedId === item.id}
      class:disabled={item.disabled}
      disabled={item.disabled}
      role="menuitem"
      onmouseenter={() => {
        if (!item.disabled) selectedId = item.id;
      }}
      onclick={() => choose(item)}
    >
      <span class="ctx-ico" aria-hidden="true">
        {#if item.icon === 'trash'}
          <TrashIcon size={15} />
        {:else if item.icon === 'archive'}
          <ArchiveIcon size={15} />
        {:else if item.icon === 'unarchive'}
          <ArchiveIcon size={15} up />
        {:else if item.icon === 'rename'}
          <Pencil size={14} />
        {:else if item.icon === 'cut'}
          <Scissors size={14} />
        {:else if item.icon === 'copy'}
          <Copy size={14} />
        {:else if item.icon === 'paste'}
          <ClipboardPaste size={14} />
        {:else if item.icon === 'select-all'}
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <rect x="4" y="4" width="16" height="16" rx="3" stroke-dasharray="3 3" />
            <path d="M8.5 9.2h7M8.5 12.2h7M8.5 15.2h4.2" />
          </svg>
        {/if}
      </span>
      <span class="ctx-label">{item.label}</span>
    </button>
  {/each}
</div>

<style>
  .ctx {
    position: fixed;
    z-index: 200;
    background: var(--bg-overlay);
    border: 1px solid var(--border-strong);
    border-radius: 9px;
    padding: 4px;
    box-shadow:
      0 14px 44px var(--shadow),
      0 0 0 1px var(--shadow);
    opacity: 0;
    transform-origin: top left;
  }
  .ctx.placed {
    animation: ctxIn 0.13s var(--ease) both;
  }
  @keyframes ctxIn {
    from {
      opacity: 0;
      transform: translateY(-4px) scale(0.97);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }
  .ctx-item {
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    height: 32px;
    padding: 0 10px 0 8px;
    border-radius: 6px;
    color: var(--text-2);
    font-size: 13px;
    text-align: left;
    transition:
      background-color 0.1s ease,
      color 0.1s ease;
  }
  .ctx-item:hover,
  .ctx-item.selected {
    background: var(--bg-active);
    color: var(--text-strong);
  }
  .ctx-ico {
    width: 18px;
    height: 18px;
    display: grid;
    place-items: center;
    color: var(--text-3);
    flex: none;
  }
  .ctx-item:hover .ctx-ico,
  .ctx-item.selected .ctx-ico {
    color: var(--text-strong);
  }
  .ctx-item.danger {
    color: var(--danger);
  }
  .ctx-item.danger .ctx-ico {
    color: var(--danger);
  }
  .ctx-item.danger:hover,
  .ctx-item.danger.selected {
    background: var(--danger-bg);
    color: var(--danger-hover);
  }
  .ctx-item.danger:hover .ctx-ico,
  .ctx-item.danger.selected .ctx-ico {
    color: var(--danger-hover);
  }
  .ctx-item.disabled,
  .ctx-item:disabled {
    opacity: 0.38;
    cursor: default;
  }
  .ctx-item.disabled:hover {
    background: transparent;
    color: var(--text-2);
  }
  .ctx-item.disabled:hover .ctx-ico {
    color: var(--text-3);
  }
  .ctx-sep {
    height: 1px;
    background: var(--border-soft);
    margin: 4px 6px;
  }
</style>
