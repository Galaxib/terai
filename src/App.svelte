<script lang="ts">
  import { onMount } from 'svelte';
  import { invoke } from '@tauri-apps/api/core';
  import Sidebar from './lib/components/Sidebar.svelte';
  import UpdateBanner from './lib/components/UpdateBanner.svelte';
  import TabBar from './lib/components/TabBar.svelte';
  import ChatHeader from './lib/components/ChatHeader.svelte';
  import MessageFeed from './lib/components/MessageFeed.svelte';
  import Composer from './lib/components/Composer.svelte';
  import PickerModal from './lib/components/PickerModal.svelte';
  import SettingsModal from './lib/components/SettingsModal.svelte';
  import PromptModal from './lib/components/PromptModal.svelte';
  import ConfirmModal from './lib/components/ConfirmModal.svelte';
  import ExtensionUiModal from './lib/components/ExtensionUiModal.svelte';
  import Lightbox from './lib/components/Lightbox.svelte';
  import Toasts from './lib/components/Toasts.svelte';
  import ContextMenu from './lib/components/ContextMenu.svelte';
  import { app } from './lib/state.svelte';
  import { initApp } from './lib/session';
  import { updater } from './lib/updater.svelte';
  import { copyText } from './lib/clipboard';
  import { themeById } from './lib/themeMeta';
  import type { CtxMenuItem } from './lib/types';

  let textMenu = $state.raw<{ x: number; y: number; items: CtxMenuItem[] } | null>(null);
  let appliedGlassKey: string | null = null;

  onMount(() => {
    void initApp();
    void updater.init();
  });

  $effect(() => {
    const root = document.documentElement;
    const theme = themeById(app.settings.theme);
    root.dataset.theme = theme.id;
    const glass = !!app.settings.glass;
    root.classList.toggle('glass', glass);
    // drop the pre-paint inline background so the themed CSS variable takes over
    root.style.removeProperty('background');
    const rm = app.settings.reduceMotion;
    root.classList.toggle('reduce-motion', rm === true);
    root.classList.toggle('force-motion', rm === false);

    // Native frosted-glass window backdrop (Windows Acrylic). Only call when the
    // toggle or the light/dark mode actually changes while glass is on.
    const glassKey = glass ? `on:${theme.mode}` : 'off';
    if (glassKey !== appliedGlassKey && (window as any).__TAURI_INTERNALS__) {
      appliedGlassKey = glassKey;
      void invoke('set_window_glass', { enabled: glass, dark: theme.mode === 'dark' }).catch((err) => {
        console.warn('Could not apply frosted-glass window effect:', err);
      });
    }
  });

  function closeTextMenu() {
    textMenu = null;
  }

  function isTextInput(el: Element): el is HTMLInputElement | HTMLTextAreaElement {
    if (el instanceof HTMLTextAreaElement) return true;
    if (el instanceof HTMLInputElement) {
      const nonText = ['button', 'checkbox', 'radio', 'file', 'range', 'color', 'submit', 'reset', 'image', 'hidden'];
      return !nonText.includes(el.type);
    }
    return false;
  }

  async function pasteInto(el: HTMLTextAreaElement | HTMLInputElement) {
    try {
      const text = await navigator.clipboard.readText();
      el.focus();
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? el.value.length;
      el.setRangeText(text, start, end, 'end');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } catch {
      app.toast('Clipboard paste is unavailable — press Ctrl+V instead');
    }
  }

  function onWindowContextMenu(e: MouseEvent) {
    if (e.defaultPrevented) return;
    // Suppress the browser menu everywhere; only our own menus are allowed.
    e.preventDefault();
    textMenu = null;

    const target = e.target as HTMLElement | null;
    if (!target || target.closest('.ctx')) return;

    const input = target.closest('textarea, input');
    if (input && isTextInput(input)) {
      const el = input;
      if (el instanceof HTMLInputElement && el.type === 'password') return;
      const start = el.selectionStart ?? 0;
      const end = el.selectionEnd ?? 0;
      const hasSel = end > start;
      const hasText = el.value.length > 0;
      const readOnly = el.readOnly || el.disabled;

      const items: CtxMenuItem[] = [
        {
          id: 'cut',
          label: 'Cut',
          icon: 'cut',
          disabled: !hasSel || readOnly,
          onSelect: () => {
            el.focus();
            document.execCommand('cut');
          },
        },
        {
          id: 'copy',
          label: 'Copy',
          icon: 'copy',
          disabled: !hasSel,
          onSelect: () => {
            el.focus();
            document.execCommand('copy');
          },
        },
        {
          id: 'paste',
          label: 'Paste',
          icon: 'paste',
          disabled: readOnly,
          onSelect: () => {
            void pasteInto(el);
          },
        },
        {
          id: 'select-all',
          label: 'Select all',
          icon: 'select-all',
          disabled: !hasText,
          dividerBefore: true,
          onSelect: () => {
            el.focus();
            el.select();
          },
        },
      ];
      textMenu = { x: e.clientX, y: e.clientY, items };
      return;
    }

    // Non-editable content: offer Copy when the user has selected some text.
    const selected = window.getSelection()?.toString() ?? '';
    if (selected.trim().length > 0) {
      textMenu = {
        x: e.clientX,
        y: e.clientY,
        items: [
          {
            id: 'copy',
            label: 'Copy',
            icon: 'copy',
            onSelect: () => {
              void copyText(selected).then((ok) => {
                if (!ok) app.toast('Could not copy to the clipboard');
              });
            },
          },
        ],
      };
    }
  }
</script>

<svelte:window oncontextmenu={onWindowContextMenu} />

<div class="app">
  <Sidebar />
  <main class="main">
    <UpdateBanner />
    <TabBar />
    <ChatHeader />
    <MessageFeed />
    <Composer />
  </main>
</div>

{#if app.picker?.type === 'settings'}
  <SettingsModal />
{:else if app.picker}
  <PickerModal />
{/if}

{#if app.textPrompt}
  {#key app.textPrompt}
    <PromptModal />
  {/key}
{/if}

{#if app.pendingUI.length}
  <ExtensionUiModal />
{/if}

{#if app.confirmDialog}
  {#key app.confirmDialog}
    <ConfirmModal />
  {/key}
{/if}

{#if app.lightbox}
  <Lightbox />
{/if}

{#if textMenu}
  <ContextMenu x={textMenu.x} y={textMenu.y} items={textMenu.items} onclose={closeTextMenu} minWidth={176} />
{/if}

<Toasts />
