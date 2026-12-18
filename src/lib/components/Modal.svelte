<script module lang="ts">
  const modalStack: symbol[] = [];

  /** True while any modal dialog is open (used by the lightbox to avoid double-Escape). */
  export function hasOpenModal(): boolean {
    return modalStack.length > 0;
  }
</script>

<script lang="ts">
  import { fade } from 'svelte/transition';
  import { onMount, onDestroy, tick } from 'svelte';
  import type { Snippet } from 'svelte';

  let {
    onclose,
    children,
    width = '480px',
    label = '',
  }: { onclose: () => void; children: Snippet; width?: string; label?: string } = $props();

  const modalId = Symbol('modal');
  let panelEl: HTMLDivElement | undefined;
  let previousFocus: HTMLElement | null = null;

  function getFocusable(): HTMLElement[] {
    if (!panelEl) return [];
    const sel =
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return Array.from(panelEl.querySelectorAll<HTMLElement>(sel)).filter(
      (el) => el.offsetParent !== null && el.getAttribute('aria-hidden') !== 'true',
    );
  }

  function initialFocusTarget(): HTMLElement | null {
    if (!panelEl) return null;
    const explicit = panelEl.querySelector<HTMLElement>('[data-autofocus]');
    if (explicit) return explicit;
    const field = panelEl.querySelector<HTMLElement>(
      'input:not([disabled]):not([type="hidden"]):not([hidden]), textarea:not([disabled]):not([hidden]), select:not([disabled]):not([hidden])',
    );
    if (field) return field;
    return getFocusable()[0] ?? null;
  }

  onMount(() => {
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    modalStack.push(modalId);
    void tick().then(() => {
      initialFocusTarget()?.focus({ preventScroll: true });
    });
  });

  onDestroy(() => {
    const i = modalStack.indexOf(modalId);
    if (i >= 0) modalStack.splice(i, 1);
    if (previousFocus && previousFocus.isConnected) {
      previousFocus.focus({ preventScroll: true });
    }
  });

  function onKey(e: KeyboardEvent) {
    if (e.isComposing || e.keyCode === 229) return;
    // Only the top-most modal reacts to keys, so stacked modals close one at a time.
    if (modalStack[modalStack.length - 1] !== modalId) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      onclose();
      return;
    }
    if (e.key === 'Tab') {
      const items = getFocusable();
      if (!items.length) {
        e.preventDefault();
        panelEl?.focus({ preventScroll: true });
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = !!active && !!panelEl?.contains(active);
      if (!inside) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="modal-layer">
  <div class="modal-backdrop" transition:fade={{ duration: 160 }} role="presentation" onclick={onclose}></div>
  <div
    class="modal-panel"
    bind:this={panelEl}
    style="width:{width}"
    role="dialog"
    aria-modal="true"
    aria-label={label}
    tabindex="-1"
  >
    {@render children()}
  </div>
</div>

<style>
  .modal-layer {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: grid;
    place-items: center;
    padding: 24px;
  }
  .modal-backdrop {
    position: absolute;
    inset: 0;
    background: var(--scrim);
    backdrop-filter: blur(3px);
  }
  .modal-panel {
    position: relative;
    max-width: calc(100vw - 32px);
    max-height: calc(100vh - 48px);
    background: var(--bg-overlay);
    border: 1px solid var(--border);
    border-radius: 12px;
    box-shadow: 0 24px 70px var(--shadow);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: modalIn 220ms var(--ease) both;
    outline: none;
  }
</style>
