<script lang="ts">
  import { tick } from 'svelte';
  import { X } from '@lucide/svelte';
  import Modal from './Modal.svelte';
  import { app } from '../state.svelte';
  import { closeTextPrompt } from '../session';

  let req = $derived(app.textPrompt);
  let value = $state(req?.value ?? '');
  let inputEl: HTMLInputElement | undefined;

  $effect(() => {
    void tick().then(() => {
      inputEl?.focus();
      inputEl?.select();
    });
  });

  function cancel() {
    const r = app.textPrompt;
    closeTextPrompt();
    r?.onCancel?.();
  }

  function confirm() {
    const r = app.textPrompt;
    if (!r) return;
    const v = value;
    closeTextPrompt();
    r.onSubmit(v);
  }
</script>

{#if req}
  <Modal onclose={cancel} width="440px" label={req.title}>
    <form
      class="prompt"
      onsubmit={(e) => {
        e.preventDefault();
        confirm();
      }}
    >
      <div class="p-head">
        <div class="p-title">{req.title}</div>
        <button type="button" class="x-btn" onclick={cancel} aria-label="Close"><X size={18} /></button>
      </div>
      <div class="p-body">
        {#if req.label}<label class="p-label" for="terai-prompt-input">{req.label}</label>{/if}
        <input
          id="terai-prompt-input"
          class="p-input"
          bind:this={inputEl}
          bind:value={value}
          placeholder={req.placeholder || ''}
          spellcheck="false"
          autocomplete="off"
        />
      </div>
      <div class="p-actions">
        <button type="button" class="btn ghost" onclick={cancel}>Cancel</button>
        <button type="submit" class="btn">{req.confirmLabel || 'Save'}</button>
      </div>
    </form>
  </Modal>
{/if}

<style>
  .prompt {
    display: flex;
    flex-direction: column;
  }
  .p-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 16px 8px 18px;
  }
  .p-title {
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
  .p-body {
    padding: 4px 18px 8px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .p-label {
    font-size: 12px;
    color: var(--text-3);
  }
  .p-input {
    height: 38px;
    background: var(--bg-well);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0 11px;
    font-size: 13.5px;
    color: var(--text);
    outline: none;
    transition: border-color 0.16s var(--ease);
  }
  .p-input:focus {
    border-color: var(--border-focus);
  }
  .p-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 10px 18px 16px;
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
