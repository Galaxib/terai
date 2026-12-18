<script lang="ts">
  import { fade } from 'svelte/transition';
  import { X } from '@lucide/svelte';
  import { app } from '../state.svelte';
  import { hasOpenModal } from './Modal.svelte';

  function close() {
    app.lightbox = null;
  }

  function onKey(e: KeyboardEvent) {
    // If a modal dialog is stacked on top, let it handle Escape.
    if (e.key === 'Escape' && !hasOpenModal()) {
      e.stopPropagation();
      close();
    }
  }
</script>

<svelte:window onkeydown={onKey} />

{#if app.lightbox}
  <div class="lightbox" transition:fade={{ duration: 180 }} role="presentation" onclick={close}>
    <button class="lb-close" onclick={close} title="Close (Esc)" aria-label="Close image">
      <X size={20} />
    </button>
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <img class="lb-img" src={app.lightbox.src} alt={app.lightbox.alt || ''} onclick={(e) => e.stopPropagation()} />
  </div>
{/if}

<style>
  .lightbox {
    position: fixed;
    inset: 0;
    z-index: 120;
    background: rgba(8, 8, 10, 0.86);
    backdrop-filter: blur(6px);
    display: grid;
    place-items: center;
    padding: 40px;
    animation: fadeIn 180ms var(--ease);
  }
  .lb-img {
    max-width: 94vw;
    max-height: 88vh;
    border-radius: 10px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    box-shadow: 0 24px 80px rgba(0, 0, 0, 0.6);
    animation: lightboxIn 220ms var(--ease) both;
    object-fit: contain;
    background: #0e0e10;
  }
  .lb-close {
    position: absolute;
    top: 18px;
    right: 20px;
    width: 38px;
    height: 38px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: rgba(255, 255, 255, 0.08);
    color: #fff;
    border: 1px solid rgba(255, 255, 255, 0.14);
    transition:
      background-color 0.15s var(--ease),
      transform 0.15s var(--ease);
  }
  .lb-close:hover {
    background: rgba(255, 255, 255, 0.18);
    transform: scale(1.05);
  }
  .lb-close:active {
    transform: scale(0.95);
  }
  @keyframes lightboxIn {
    from {
      opacity: 0;
      transform: scale(0.96);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }
</style>
