<script lang="ts">
  import { tick } from 'svelte';
  import { X } from '@lucide/svelte';
  import Modal from './Modal.svelte';
  import { app } from '../state.svelte';
  import { respondExtensionUI } from '../session';

  let req = $derived(app.pendingUI[0] ?? null);
  let textValue = $state('');
  let inputEl: HTMLInputElement | undefined;
  let areaEl: HTMLTextAreaElement | undefined;
  let lastId = '';

  $effect(() => {
    const r = req;
    if (!r) return;
    if (r.id !== lastId) {
      lastId = r.id;
      textValue = r.method === 'editor' ? r.prefill || '' : '';
      void tick().then(() => {
        if (r.method === 'editor') areaEl?.focus();
        else inputEl?.focus();
      });
    }
  });

  function cancel() {
    if (!req) return;
    void respondExtensionUI(req, { cancelled: true });
  }

  function confirm() {
    if (!req) return;
    void respondExtensionUI(req, { confirmed: true });
  }

  function pick(opt: string) {
    if (!req) return;
    void respondExtensionUI(req, { value: opt });
  }

  function submitValue() {
    if (!req) return;
    void respondExtensionUI(req, { value: textValue });
  }
</script>

{#if req}
  <Modal onclose={cancel} width="470px" label={req.title || 'Extension request'}>
    <div class="ext">
      <div class="ext-head">
        <div class="ext-title">{req.title || 'Extension request'}</div>
        <button class="x-btn" onclick={cancel} aria-label="Close"><X size={18} /></button>
      </div>

      {#if req.message}
        <div class="ext-msg">{req.message}</div>
      {/if}

      {#if req.method === 'select'}
        <div class="ext-options">
          {#each req.options ?? [] as opt, i (i)}
            <button class="opt-btn" onclick={() => pick(opt)}>{opt}</button>
          {/each}
        </div>
      {:else if req.method === 'confirm'}
        <div class="ext-actions">
          <button class="btn ghost" onclick={() => respondExtensionUI(req, { confirmed: false })}>No</button>
          <button class="btn" onclick={confirm}>Yes</button>
        </div>
      {:else if req.method === 'input'}
        <form
          onsubmit={(e) => {
            e.preventDefault();
            submitValue();
          }}
        >
          <input class="ext-input" bind:this={inputEl} bind:value={textValue} placeholder={req.placeholder || ''} spellcheck="false" autocomplete="off" />
          <div class="ext-actions">
            <button type="button" class="btn ghost" onclick={cancel}>Cancel</button>
            <button type="submit" class="btn">OK</button>
          </div>
        </form>
      {:else if req.method === 'editor'}
        <form
          onsubmit={(e) => {
            e.preventDefault();
            submitValue();
          }}
        >
          <textarea class="ext-textarea" bind:this={areaEl} bind:value={textValue} rows="8" spellcheck="false"></textarea>
          <div class="ext-actions">
            <button type="button" class="btn ghost" onclick={cancel}>Cancel</button>
            <button type="submit" class="btn">OK</button>
          </div>
        </form>
      {/if}

      {#if typeof req.timeout === 'number' && req.timeout > 0}
        <div class="ext-timeout">This request expires automatically after {Math.round(req.timeout / 1000)}s.</div>
      {/if}
    </div>
  </Modal>
{/if}

<style>
  .ext {
    display: flex;
    flex-direction: column;
    padding-bottom: 4px;
  }
  .ext-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 16px 8px 18px;
  }
  .ext-title {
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
  .ext-msg {
    padding: 0 18px 12px;
    font-size: 13.5px;
    color: var(--text-2);
    white-space: pre-wrap;
    word-break: break-word;
    user-select: text;
  }
  .ext-options {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 0 18px 12px;
  }
  .opt-btn {
    text-align: left;
    padding: 10px 12px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--bg-surface);
    color: var(--text);
    font-size: 13.5px;
    transition:
      background-color 0.14s var(--ease),
      border-color 0.14s var(--ease),
      transform 0.14s var(--ease);
  }
  .opt-btn:hover {
    background: var(--bg-raised);
    border-color: var(--border-strong);
    transform: translateX(2px);
  }
  form {
    padding: 0 18px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .ext-input {
    width: 100%;
    height: 38px;
    background: var(--bg-well);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0 11px;
    font-size: 13.5px;
    color: var(--text);
    outline: none;
  }
  .ext-input:focus,
  .ext-textarea:focus {
    border-color: var(--border-focus);
  }
  .ext-textarea {
    width: 100%;
    resize: vertical;
    min-height: 120px;
    background: var(--bg-well);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 9px 11px;
    font-family: var(--mono);
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--text);
    outline: none;
  }
  .ext-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 4px 18px 14px;
  }
  form .ext-actions {
    padding: 0 0 14px;
  }
  .ext-timeout {
    padding: 0 18px 12px;
    font-size: 11.5px;
    color: var(--text-4);
  }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--accent-fg);
    background: var(--accent);
    border: 1px solid var(--accent);
    border-radius: 7px;
    padding: 7px 13px;
    transition:
      transform 0.14s var(--ease),
      background-color 0.14s var(--ease);
  }
  .btn:hover {
    transform: translateY(-1px);
  }
  .btn:active {
    transform: scale(0.97);
  }
  .btn.ghost {
    background: transparent;
    color: var(--text);
    border-color: var(--border-strong);
  }
  .btn.ghost:hover {
    background: var(--bg-raised);
  }
</style>
