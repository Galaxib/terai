<script lang="ts">
  import { fly, fade } from 'svelte/transition';
  import { app } from '../state.svelte';
</script>

<div class="toasts" aria-live="polite">
  {#each app.toasts as t (t.id)}
    <div class="toast" in:fly={{ y: 10, duration: 180 }} out:fade={{ duration: 160 }}>{t.text}</div>
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    bottom: 104px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    z-index: 300;
    pointer-events: none;
  }
  .toast {
    background: var(--bg-overlay);
    border: 1px solid var(--border);
    color: var(--text);
    font-size: 13px;
    padding: 8px 14px;
    border-radius: 8px;
    box-shadow: 0 6px 24px var(--shadow);
    max-width: 480px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
