<script lang="ts">
  import { renderMarkdown } from '../markdown';
  import { copyText } from '../clipboard';
  import { openUrl } from '../pi';

  let { text }: { text: string } = $props();

  let html = $derived(renderMarkdown(text));

  async function handleClick(e: MouseEvent) {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const copyBtn = target.closest('[data-copy-code]') as HTMLElement | null;
    if (copyBtn) {
      const block = copyBtn.closest('.codeblock');
      const code = block?.querySelector('code')?.textContent ?? '';
      const ok = await copyText(code);
      if (ok) {
        copyBtn.textContent = 'Copied';
        copyBtn.classList.add('copied');
        setTimeout(() => {
          if (copyBtn.isConnected) {
            copyBtn.textContent = 'Copy';
            copyBtn.classList.remove('copied');
          }
        }, 1400);
      }
      e.preventDefault();
      return;
    }

    const link = target.closest('a') as HTMLAnchorElement | null;
    if (link && link.href) {
      e.preventDefault();
      const realHref = link.getAttribute('href') || '';
      if (realHref && !realHref.startsWith('#')) {
        try {
          await openUrl(realHref);
        } catch {
          /* ignore */
        }
      }
      return;
    }

    const img = target.closest('img[data-md-image]') as HTMLImageElement | null;
    if (img) {
      e.preventDefault();
      const { app } = await import('../state.svelte');
      app.lightbox = { src: img.currentSrc || img.src, alt: img.alt };
    }
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="md" onclick={handleClick}>{@html html}</div>
