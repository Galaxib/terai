<script lang="ts">
  import { tick } from 'svelte';
  import { Search, Check, X } from '@lucide/svelte';
  import Modal from './Modal.svelte';
  import { app } from '../state.svelte';
  import { setModel, setThinking, switchSession, forkFromEntry, rewindToEntry, closePicker } from '../session';
  import { THINKING_DESCRIPTIONS } from '../commands';

  interface Row {
    key: string;
    title: string;
    subtitle?: string;
    active?: boolean;
    badge?: string;
    onPick: () => void;
  }

  let picker = $derived(app.picker);
  let type = $derived(picker?.type ?? 'model');
  let search = $state(picker?.type === 'model' ? (picker.query ?? '') : '');
  let selected = $state(0);
  let searchEl: HTMLInputElement | undefined;
  let listEl: HTMLDivElement | undefined;

  let title = $derived(
    type === 'model'
      ? 'Switch model'
      : type === 'thinking'
        ? 'Thinking effort'
        : type === 'resume'
          ? 'Switch conversation'
          : type === 'rewind'
            ? 'Rewind conversation'
            : 'Fork from a message',
  );
  let hasSearch = $derived(type === 'model' || type === 'resume' || type === 'rewind');
  let searchPlaceholder = $derived(
    type === 'model' ? 'Search models…' : type === 'resume' ? 'Search conversations…' : 'Search messages…',
  );

  function relDay(ms: number): string {
    if (!ms) return '';
    const d = new Date(ms);
    const now = new Date();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((startToday - startDay) / 86400000);
    if (days === 0) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (days === 1) return 'Yesterday';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  let rows = $derived.by<Row[]>(() => {
    const q = search.trim().toLowerCase();
    if (type === 'model') {
      return app.models
        .filter((m) => !q || `${m.name || ''} ${m.id} ${m.provider}`.toLowerCase().includes(q))
        .map((m) => ({
          key: `${m.provider}/${m.id}`,
          title: m.name || m.id,
          subtitle: `${m.provider}/${m.id}${m.contextWindow ? ` · ${Math.round(m.contextWindow / 1000)}k context` : ''}`,
          active: app.model?.provider === m.provider && app.model?.id === m.id,
          badge: m.input?.includes('image') ? 'vision' : undefined,
          onPick: () => void setModel(m),
        }));
    }
    if (type === 'thinking') {
      const levels = app.thinkingLevels?.length ? app.thinkingLevels : ['off'];
      return levels.map((l) => ({
        key: l,
        title: l,
        subtitle: THINKING_DESCRIPTIONS[l] || '',
        active: app.thinkingLevel === l,
        onPick: () => void setThinking(l),
      }));
    }
    if (type === 'resume') {
      return app.sessions
        .filter((s) => s.messages > 0 || s.path === app.sessionFile)
        .filter((s) => {
          if (!q) return true;
          return `${s.name ?? ''} ${s.first_user} ${s.preview} ${s.cwd}`.toLowerCase().includes(q);
        })
        .map((s) => ({
          key: s.path,
          title: s.name?.trim() || s.first_user || 'New chat',
          subtitle: s.preview || s.cwd,
          active: s.path === app.sessionFile,
          badge: relDay(s.updated_ms),
          onPick: () => void switchSession(s.path),
        }));
    }
    if (type === 'rewind') {
      const list = picker?.rewindMessages ?? [];
      return list
        .map((m, i) => ({ m, n: i + 1 }))
        .filter(({ m }) => !q || m.text.toLowerCase().includes(q))
        .map(({ m, n }) => ({
          key: m.entryId,
          title: m.text.replace(/\s+/g, ' ').trim().slice(0, 120) || `Message ${n}`,
          subtitle: 'Rewind to before this message',
          onPick: () => void rewindToEntry(m.entryId),
        }));
    }
    const list = picker?.forkMessages ?? [];
    return list.map((m, i) => ({
      key: m.entryId,
      title: m.text.replace(/\s+/g, ' ').trim().slice(0, 120) || `Message ${i + 1}`,
      subtitle: `Message ${i + 1}`,
      onPick: () => void forkFromEntry(m.entryId),
    }));
  });

  $effect(() => {
    void search;
    selected = 0;
  });

  $effect(() => {
    const idx = selected;
    if (!rows.length) return;
    void tick().then(() => {
      const el = listEl?.querySelectorAll<HTMLElement>('.picker-row')[idx];
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    });
  });

  $effect(() => {
    if (rows.length === 0) {
      if (selected !== 0) selected = 0;
    } else if (selected >= rows.length) {
      selected = rows.length - 1;
    }
  });

  $effect(() => {
    if (!hasSearch) return;
    void tick().then(() => searchEl?.focus());
  });

  function onKeydown(e: KeyboardEvent) {
    if (e.isComposing || e.keyCode === 229) return;
    // Another modal stacked on top owns the keyboard.
    if (document.querySelectorAll('.modal-layer').length > 1) return;
    const target = e.target as HTMLElement | null;
    // Let buttons/links handle their own Enter/Space activation.
    if (target && target.closest('button, a, input[type="checkbox"]') && (e.key === 'Enter' || e.key === ' ') && target.closest('.x-btn')) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (rows.length) selected = (selected + 1) % rows.length;
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (rows.length) selected = (selected - 1 + rows.length) % rows.length;
    } else if (e.key === 'Enter') {
      e.preventDefault();
      rows[selected]?.onPick();
    }
  }
</script>

<svelte:window onkeydown={onKeydown} />

<Modal onclose={closePicker} width="540px" label={title}>
  <div class="picker">
    <div class="picker-head">
      <div class="picker-title">{title}</div>
      <button class="x-btn" onclick={closePicker} aria-label="Close">
        <X size={18} />
      </button>
    </div>

    {#if hasSearch}
      <div class="search-wrap">
        <Search size={15} />
        <input bind:this={searchEl} bind:value={search} placeholder={searchPlaceholder} spellcheck="false" autocomplete="off" />
      </div>
    {/if}

    <div class="picker-list" bind:this={listEl}>
      {#if rows.length === 0}
        <div class="picker-empty">No matches</div>
      {/if}
      {#each rows as row, i (row.key)}
        <button
          class="picker-row"
          class:selected={i === selected}
          onmouseenter={() => (selected = i)}
          onfocus={() => (selected = i)}
          onclick={() => row.onPick()}
        >
          <div class="row-main">
            <span class="row-title">{row.title}</span>
            {#if row.subtitle}<span class="row-sub">{row.subtitle}</span>{/if}
          </div>
          {#if row.badge}<span class="row-badge">{row.badge}</span>{/if}
          {#if row.active}<span class="row-check"><Check size={15} /></span>{/if}
        </button>
      {/each}
    </div>

    <div class="picker-foot">
      <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
      <span><kbd>Enter</kbd> select</span>
      <span><kbd>Esc</kbd> close</span>
    </div>
  </div>
</Modal>

<style>
  .picker {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .picker-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 16px 10px 18px;
  }
  .picker-title {
    font-size: 15px;
    font-weight: 650;
    color: var(--text-strong);
  }
  .x-btn {
    width: 30px;
    height: 30px;
    display: grid;
    place-items: center;
    border-radius: 7px;
    color: var(--text-4);
    transition:
      background-color 0.14s var(--ease),
      color 0.14s var(--ease);
  }
  .x-btn:hover {
    background: var(--bg-raised);
    color: var(--text-strong);
  }
  .search-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 16px 8px;
    padding: 0 11px;
    height: 38px;
    background: var(--bg-well);
    border: 1px solid var(--border);
    border-radius: 8px;
    color: var(--text-4);
    transition: border-color 0.16s var(--ease);
  }
  .search-wrap:focus-within {
    border-color: var(--border-focus);
  }
  .search-wrap input {
    flex: 1;
    min-width: 0;
    background: transparent;
    border: none;
    outline: none;
    font-size: 13.5px;
    color: var(--text);
  }
  .search-wrap input::placeholder {
    color: var(--text-4);
  }
  .picker-list {
    overflow-y: auto;
    max-height: 380px;
    padding: 4px 8px 8px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .picker-empty {
    text-align: center;
    color: var(--text-4);
    font-size: 13px;
    padding: 28px 0;
  }
  .picker-row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 8px 11px;
    border-radius: 8px;
    text-align: left;
    flex: none;
    transition: background-color 0.12s var(--ease);
  }
  .picker-row.selected {
    background: var(--bg-active);
  }
  .row-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .row-title {
    font-size: 13.5px;
    font-weight: 600;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .row-sub {
    font-size: 12px;
    color: var(--text-4);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .row-badge {
    flex: none;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--text-4);
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 2px 5px;
  }
  .row-check {
    color: var(--text-strong);
    display: grid;
    place-items: center;
    flex: none;
  }
  .picker-foot {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 9px 18px;
    border-top: 1px solid var(--border-soft);
    color: var(--text-4);
    font-size: 11.5px;
  }
  kbd {
    font-family: var(--mono);
    font-size: 10.5px;
    background: var(--bg-raised);
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 1px 4px;
    color: var(--text-3);
    margin-right: 3px;
  }
</style>
