<script lang="ts">
  import { X } from '@lucide/svelte';
  import Modal from './Modal.svelte';
  import TrashIcon from './icons/TrashIcon.svelte';
  import { app } from '../state.svelte';
  import { closeConfirmDialog } from '../session';

  let req = $derived(app.confirmDialog);

  function confirm() {
    const r = app.confirmDialog;
    if (!r) return;
    closeConfirmDialog();
    r.onConfirm();
  }
</script>

{#if req}
  <Modal onclose={closeConfirmDialog} width="430px" label={req.title}>
    <div class="confirm">
      <div class="cf-head">
        <div class="cf-title-wrap">
          {#if req.danger}
            <span class="cf-badge"><TrashIcon size={16} /></span>
          {/if}
          <div class="cf-title">{req.title}</div>
        </div>
        <button class="x-btn" onclick={closeConfirmDialog} aria-label="Close"><X size={18} /></button>
      </div>
      <div class="cf-msg">{req.message}</div>
      <div class="cf-actions">
        <button class="btn ghost" data-autofocus onclick={closeConfirmDialog}>Cancel</button>
        <button class="btn" class:danger={req.danger} onclick={confirm}>
          {#if req.danger && req.icon === 'trash'}<TrashIcon size={14} />{/if}
          {req.confirmLabel}
        </button>
      </div>
    </div>
  </Modal>
{/if}

<style>
  .confirm {
    display: flex;
    flex-direction: column;
  }
  .cf-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 16px 8px 18px;
  }
  .cf-title-wrap {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .cf-badge {
    width: 30px;
    height: 30px;
    border-radius: 8px;
    display: grid;
    place-items: center;
    flex: none;
    color: var(--danger);
    background: var(--danger-bg);
    border: 1px solid var(--danger-border);
  }
  .cf-title {
    font-size: 15px;
    font-weight: 650;
    color: var(--text-strong);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .x-btn {
    width: 30px;
    height: 30px;
    display: grid;
    place-items: center;
    border-radius: 7px;
    color: var(--text-4);
    flex: none;
    transition:
      background-color 0.14s var(--ease),
      color 0.14s var(--ease);
  }
  .x-btn:hover {
    background: var(--bg-raised);
    color: var(--text-strong);
  }
  .cf-msg {
    padding: 2px 18px 14px 18px;
    font-size: 13.5px;
    line-height: 1.5;
    color: var(--text-2);
    word-break: break-word;
    user-select: text;
  }
  .cf-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 10px 18px 16px;
    border-top: 1px solid var(--border-soft);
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
      background-color 0.14s var(--ease),
      border-color 0.14s var(--ease);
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
  .btn.danger {
    background: var(--danger-solid);
    border-color: var(--danger-solid);
    color: #ffffff;
  }
  .btn.danger:hover {
    background: var(--danger-solid-hover);
    border-color: var(--danger-solid-hover);
  }
</style>
