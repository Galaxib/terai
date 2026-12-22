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
  import { readClipboardText } from './lib/pi';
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
    let text: string | null = null;
    try {
      text = await readClipboardText();
    } catch {
      /* fall back to the web clipboard API */
    }
    if (text === null) {
      try {
        text = await navigator.clipboard.readText();
      } catch {
        app.toast('Clipboard paste is unavailable — press Ctrl+V instead');
        return;
      }
    }
    if (!text) return;
    el.focus();
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    el.setRangeText(text, start, end, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function messageTextRoots(msgEl: Element): HTMLElement[] {
    const selectors = [
      '.msg-text.plain',
      '.assistant-text',
      '.thinking-body',
      '.msg-error',
      '.msg-muted',
      '.tool-pre',
      '.tool-wait',
    ];
    const roots: HTMLElement[] = [];
    for (const sel of selectors) {
      for (const el of Array.from(msgEl.querySelectorAll<HTMLElement>(sel))) {
        if (roots.some((r) => r === el || r.contains(el) || el.contains(r))) continue;
        if ((el.textContent || '').trim()) roots.push(el);
      }
    }
    return roots;
  }

  function messageCopyText(msgEl: Element): string {
    return messageTextRoots(msgEl)
      .map((el) => (el.innerText || el.textContent || '').trim())
      .filter(Boolean)
      .join('\n\n');
  }

  function selectMessageText(msgEl: Element): boolean {
    const roots = messageTextRoots(msgEl);
    if (!roots.length) return false;
    const visible = roots.find((el) => el.getClientRects().length > 0 && window.getComputedStyle(el).visibility !== 'hidden');
    const target = visible ?? roots[0];
    const range = document.createRange();
    range.selectNodeContents(target);
    const sel = window.getSelection();
    if (!sel) return false;
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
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

    // Non-editable content: selection copy + convenient message copy/select.
    const selected = window.getSelection()?.toString() ?? '';
    const selectedText = selected.trim();
    const msgEl = target.closest('.msg') as HTMLElement | null;
    const items: CtxMenuItem[] = [];
    if (selectedText.length > 0) {
      items.push({
        id: 'copy',
        label: msgEl ? 'Copy selection' : 'Copy',
        icon: 'copy',
        onSelect: () => {
          void copyText(selected).then((ok) => {
            if (!ok) app.toast('Could not copy to the clipboard');
          });
        },
      });
    }
    if (msgEl && !target.closest('.msg-actions')) {
      const copyMsg = messageCopyText(msgEl);
      items.push({
        id: 'copy-message',
        label: 'Copy message',
        icon: 'copy',
        disabled: !copyMsg,
        dividerBefore: items.length > 0,
        onSelect: () => {
          void copyText(copyMsg).then((ok) => app.toast(ok ? 'Copied message' : 'Could not copy to the clipboard'));
        },
      });
      items.push({
        id: 'select-message',
        label: 'Select message text',
        icon: 'select-all',
        disabled: !copyMsg,
        onSelect: () => {
          if (!selectMessageText(msgEl)) app.toast('Nothing to select');
        },
      });
    }
    if (items.length > 0) {
      textMenu = { x: e.clientX, y: e.clientY, items };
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
