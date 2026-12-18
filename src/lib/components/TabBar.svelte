<script lang="ts">
  import { Plus, X } from '@lucide/svelte';
  import ProcessingIcon from './icons/ProcessingIcon.svelte';
  import { app } from '../state.svelte';
  import { switchTab, closeTab, newSession } from '../session';
</script>

<div class="tabbar" role="tablist" aria-label="Open chats">
  <div class="tab-scroll">
    {#each app.tabs as t (t.id)}
      <div class="tab" class:active={t.id === app.activeTabId} class:errored={t.errored} role="presentation">
        <button
          class="tab-main"
          type="button"
          role="tab"
          aria-selected={t.id === app.activeTabId}
          title={t.title}
          onclick={() => switchTab(t.id)}
          onauxclick={(e) => {
            if (e.button === 1) {
              e.preventDefault();
              closeTab(t.id);
            }
          }}
        >
          {#if t.running}
            <span class="tab-spin" aria-hidden="true"><ProcessingIcon size={12} /></span>
          {:else if t.errored}
            <span class="tab-dot err" aria-label="Disconnected"></span>
          {/if}
          <span class="tab-title">{t.title}</span>
        </button>
        <button
          class="tab-close"
          type="button"
          title="Close tab"
          aria-label="Close tab {t.title}"
          onclick={(e) => {
            e.stopPropagation();
            closeTab(t.id);
          }}
        >
          <X size={12} />
        </button>
      </div>
    {/each}
  </div>
  <button class="tab-new" type="button" title="New chat tab" aria-label="New chat tab" onclick={() => newSession()}>
    <Plus size={15} />
  </button>
</div>

<style>
  .tabbar {
    flex: none;
    height: 35px;
    display: flex;
    align-items: stretch;
    gap: 2px;
    padding: 4px 8px 0;
    background: var(--bg-sidebar);
    position: relative;
    z-index: 10;
    user-select: none;
  }
  .tab-scroll {
    display: flex;
    align-items: stretch;
    gap: 2px;
    flex: 1;
    min-width: 0;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
  }
  .tab-scroll::-webkit-scrollbar {
    display: none;
  }
  .tab {
    display: flex;
    align-items: center;
    flex: 0 1 190px;
    min-width: 96px;
    max-width: 200px;
    height: 30px;
    border-radius: 7px 7px 0 0;
    color: var(--text-3);
    background: transparent;
    position: relative;
    transition:
      background-color 0.15s var(--ease),
      color 0.15s var(--ease);
  }
  .tab:hover {
    background: var(--bg-surface);
    color: var(--text);
  }
  .tab.active {
    background: var(--bg-header);
    color: var(--text-strong);
  }
  .tab-main {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 2px 0 10px;
    background: none;
    border: none;
    color: inherit;
    font-size: 12.5px;
    font-weight: 500;
    text-align: left;
  }
  .tab.active .tab-main {
    font-weight: 600;
  }
  .tab-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tab-spin {
    flex: none;
    display: inline-flex;
    align-items: center;
    width: 12px;
    height: 12px;
  }
  .tab-dot {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--text-5);
  }
  .tab-dot.err {
    background: var(--danger);
  }
  .tab-close {
    flex: none;
    width: 18px;
    height: 18px;
    display: grid;
    place-items: center;
    border-radius: 4px;
    color: var(--text-4);
    margin-right: 4px;
    opacity: 0;
    transition:
      opacity 0.12s ease,
      background-color 0.12s ease,
      color 0.12s ease;
  }
  .tab:hover .tab-close,
  .tab.active .tab-close,
  .tab:focus-within .tab-close {
    opacity: 1;
  }
  .tab-close:hover {
    background: var(--bg-active);
    color: var(--text-strong);
  }
  .tab-new {
    flex: none;
    width: 28px;
    height: 28px;
    margin: 1px 0 2px 3px;
    display: grid;
    place-items: center;
    border-radius: 6px;
    color: var(--text-3);
    background: transparent;
    transition:
      background-color 0.14s var(--ease),
      color 0.14s var(--ease);
  }
  .tab-new:hover {
    background: var(--bg-surface);
    color: var(--text);
  }
</style>
