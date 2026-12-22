<script lang="ts">
  import { X, ExternalLink, Heart } from '@lucide/svelte';
  import Modal from './Modal.svelte';
  import { openUrl } from '../pi';

  let { onclose }: { onclose: () => void } = $props();

  type CreditItem = { name: string; by: string; license: string; note?: string; url?: string };
  type CreditGroup = { title: string; items: CreditItem[] };

  const GROUPS: CreditGroup[] = [
    {
      title: 'TerAI',
      items: [
        {
          name: 'TerAI',
          by: 'Made by Galaxib',
          license: 'MIT License',
          note: 'A cozy, Discord-ish desktop chat wrapper for the pi coding agent — just a fun side project.',
          url: 'https://github.com/Galaxib/terai',
        },
      ],
    },
    {
      title: 'Bundled with the installer',
      items: [
        {
          name: 'pi coding agent',
          by: 'Earendil Inc.',
          license: 'MIT',
          note: 'The coding agent that powers every chat — pi.dev',
          url: 'https://github.com/earendil-works/pi',
        },
        {
          name: 'Node.js',
          by: 'Node.js contributors',
          license: 'MIT + third-party notices',
          note: 'JavaScript runtime bundled for pi — nodejs.org',
          url: 'https://nodejs.org',
        },
        {
          name: 'pi-claude-rewind',
          by: 'Wcowin',
          license: 'MIT',
          note: 'Workspace snapshots for /rewind, bundled and auto-loaded by TerAI',
          url: 'https://github.com/Wcowin/pi-claude-rewind',
        },
      ],
    },
    {
      title: 'Built with',
      items: [
        {
          name: 'Tauri',
          by: 'The Tauri Programme',
          license: 'Apache-2.0 OR MIT',
          note: 'Native shell, dialogs, process & updater plugins — tauri.app',
          url: 'https://tauri.app',
        },
        {
          name: 'Svelte',
          by: 'Svelte contributors',
          license: 'MIT',
          note: 'UI framework — svelte.dev',
          url: 'https://svelte.dev',
        },
        {
          name: 'Vite',
          by: 'Vite contributors',
          license: 'MIT',
          note: 'Frontend build tool — vite.dev',
          url: 'https://vite.dev',
        },
        {
          name: 'Lucide',
          by: 'Lucide contributors',
          license: 'ISC',
          note: 'Icon set — lucide.dev',
          url: 'https://lucide.dev',
        },
        {
          name: 'highlight.js',
          by: 'highlight.js contributors',
          license: 'BSD-3-Clause',
          note: 'Syntax highlighting — highlightjs.org',
          url: 'https://highlightjs.org',
        },
        {
          name: 'markdown-it',
          by: 'markdown-it contributors',
          license: 'MIT',
          note: 'Markdown renderer',
          url: 'https://github.com/markdown-it/markdown-it',
        },
        {
          name: 'Rust crates',
          by: 'Rust community',
          license: 'MIT / Apache-2.0 and others',
          note: 'Required crates are pinned in src-tauri/Cargo.lock; each keeps its own license.',
        },
      ],
    },
  ];

  function link(url: string) {
    void openUrl(url).catch(() => {});
  }
</script>

<Modal onclose={onclose} width="530px" label="Credits & licenses">
  <div class="credits">
    <div class="cr-head">
      <div class="cr-head-text">
        <div class="cr-title"><Heart size={15} /> Credits &amp; licenses</div>
        <div class="cr-sub">TerAI is a fun side project by Galaxib. Thanks to everyone below for making the toys it stands on.</div>
      </div>
      <button class="x-btn" onclick={onclose} aria-label="Close"><X size={18} /></button>
    </div>

    <div class="cr-body">
      {#each GROUPS as group (group.title)}
        <div class="cr-group">
          <div class="cr-section">{group.title}</div>
          {#each group.items as item (item.name)}
            <div class="cr-item">
              <div class="cr-item-main">
                <div class="cr-item-name">
                  <span>{item.name}</span>
                  <span class="cr-license">{item.license}</span>
                </div>
                <div class="cr-item-note">{item.by}{item.note ? ` · ${item.note}` : ''}</div>
              </div>
              {#if item.url}
                <button
                  class="cr-link"
                  type="button"
                  onclick={() => link(item.url!)}
                  title="Open {item.name} website"
                  aria-label="Open {item.name} website"
                >
                  <ExternalLink size={13} />
                </button>
              {/if}
            </div>
          {/each}
        </div>
      {/each}

      <div class="cr-foot">
        <div class="cr-fine">
          TerAI is MIT-licensed (© 2026 Galaxib) and provided as-is, without warranty. Not affiliated with or endorsed by
          Discord, Earendil Inc./pi, or any model provider. Full third-party license texts and disclaimers are in the
          repository's <code>licenses/</code> folder and <code>THIRD-PARTY-NOTICES.md</code>.
        </div>
        <div class="cr-links">
          <button class="cr-pill" type="button" onclick={() => link('https://github.com/Galaxib/terai')}>
            <ExternalLink size={12} /> Source
          </button>
          <button
            class="cr-pill"
            type="button"
            onclick={() => link('https://github.com/Galaxib/terai/blob/main/THIRD-PARTY-NOTICES.md')}
          >
            <ExternalLink size={12} /> Third-party notices
          </button>
          <button class="cr-pill" type="button" onclick={() => link('https://github.com/Galaxib/terai/blob/main/LICENSE')}>
            <ExternalLink size={12} /> MIT License
          </button>
        </div>
      </div>
    </div>
  </div>
</Modal>

<style>
  .credits {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .cr-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 16px 14px 10px 18px;
  }
  .cr-head-text {
    min-width: 0;
  }
  .cr-title {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 15px;
    font-weight: 650;
    color: var(--text-strong);
  }
  .cr-title :global(svg) {
    color: var(--think-accent, var(--accent));
  }
  .cr-sub {
    margin-top: 4px;
    font-size: 12px;
    line-height: 1.45;
    color: var(--text-4);
  }
  .x-btn {
    flex: none;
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
  .cr-body {
    overflow-y: auto;
    max-height: calc(100vh - 240px);
    padding: 2px 18px 16px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .cr-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .cr-section {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: var(--text-4);
    margin-bottom: 2px;
  }
  .cr-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 8px 7px 10px;
    border-radius: 8px;
    background: var(--bg-well);
    border: 1px solid var(--border-soft);
  }
  .cr-item-main {
    flex: 1;
    min-width: 0;
  }
  .cr-item-name {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    font-size: 13px;
    font-weight: 600;
    color: var(--text);
  }
  .cr-license {
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--text-3);
    background: var(--bg-raised);
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 1px 5px;
    line-height: 1.5;
  }
  .cr-item-note {
    margin-top: 1px;
    font-size: 11.5px;
    line-height: 1.4;
    color: var(--text-4);
    word-break: break-word;
  }
  .cr-link {
    flex: none;
    width: 26px;
    height: 26px;
    display: grid;
    place-items: center;
    border-radius: 6px;
    color: var(--text-3);
    transition:
      background-color 0.14s var(--ease),
      color 0.14s var(--ease);
  }
  .cr-link:hover {
    background: var(--bg-raised);
    color: var(--text-strong);
  }
  .cr-foot {
    display: flex;
    flex-direction: column;
    gap: 8px;
    border-top: 1px solid var(--border-soft);
    padding-top: 10px;
  }
  .cr-fine {
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--text-4);
  }
  .cr-fine code {
    font-family: var(--mono);
    font-size: 0.95em;
    color: var(--text-3);
  }
  .cr-links {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .cr-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 9px;
    border-radius: 6px;
    border: 1px solid var(--border);
    color: var(--text-2);
    font-size: 11.5px;
    font-weight: 600;
    transition:
      background-color 0.14s var(--ease),
      color 0.14s var(--ease),
      border-color 0.14s var(--ease);
  }
  .cr-pill:hover {
    background: var(--bg-raised);
    color: var(--text-strong);
    border-color: var(--border-strong);
  }
</style>
