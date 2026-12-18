<script lang="ts">
  import { Download, X } from '@lucide/svelte';
  import { updater } from '../updater.svelte';
</script>

{#if updater.bannerVisible}
  <div class="update-banner" class:busy={updater.status === 'downloading' || updater.status === 'installing'}>
    <span class="ub-icon" class:spin={updater.status === 'downloading' || updater.status === 'installing'}>
      {#if updater.status === 'available'}
        <Download size={14} />
      {:else}
        <span class="ub-rotor" aria-hidden="true"></span>
      {/if}
    </span>
    <div class="ub-text">
      {#if updater.status === 'available'}
        <strong>Update available</strong>
        <span>v{updater.available?.version} · you have v{updater.version}</span>
      {:else if updater.status === 'downloading'}
        <strong>Downloading update…</strong>
        <span>{updater.percent != null ? updater.percent + '%' : updater.downloaded > 0 ? (updater.downloaded / 1048576).toFixed(1) + ' MB' : 'Starting…'}</span>
      {:else}
        <strong>Installing update…</strong>
        <span>TerAI will restart automatically</span>
      {/if}
    </div>
    {#if updater.status === 'available'}
      <div class="ub-actions">
        <button class="ub-btn" onclick={() => void updater.install()}>Install update</button>
        <button class="ub-btn ghost" onclick={() => updater.dismiss()} title="Later" aria-label="Later"><X size={14} /></button>
      </div>
    {/if}
    {#if updater.status === 'downloading'}
      <div class="ub-progress"><div style="width:{updater.percent ?? 8}%"></div></div>
    {/if}
  </div>
{/if}

<style>
  .update-banner {
    position: relative;
    flex: none;
    min-height: 34px;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 5px 12px;
    background: color-mix(in srgb, var(--accent) 9%, var(--bg-surface));
    border-bottom: 1px solid color-mix(in srgb, var(--accent) 28%, var(--border-soft));
    color: var(--text);
    z-index: 12;
    overflow: hidden;
    animation: bannerIn 0.2s var(--ease) both;
  }
  .ub-icon {
    flex: none;
    display: grid;
    place-items: center;
    width: 17px;
    height: 17px;
    color: var(--accent);
  }
  .ub-rotor {
    width: 13px;
    height: 13px;
    border-radius: 50%;
    border: 1.8px solid color-mix(in srgb, var(--accent) 25%, transparent);
    border-top-color: var(--accent);
    animation: ubSpin 0.9s linear infinite;
  }
  .ub-text {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-size: 12.5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ub-text strong {
    color: var(--text-strong);
    font-weight: 650;
    flex: none;
  }
  .ub-text span {
    color: var(--text-3);
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ub-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
  }
  .ub-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 24px;
    padding: 0 10px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    background: var(--accent);
    color: var(--accent-fg);
    transition:
      transform 0.14s var(--ease),
      background-color 0.14s var(--ease);
  }
  .ub-btn:hover {
    background: var(--accent-hover);
    transform: translateY(-1px);
  }
  .ub-btn.ghost {
    width: 24px;
    padding: 0;
    background: transparent;
    color: var(--text-3);
    border: 1px solid var(--border);
  }
  .ub-btn.ghost:hover {
    background: var(--bg-raised);
    color: var(--text);
  }
  .ub-progress {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    background: color-mix(in srgb, var(--accent) 15%, transparent);
  }
  .ub-progress > div {
    height: 100%;
    background: var(--accent);
    transition: width 0.2s linear;
  }
  @keyframes ubSpin {
    to {
      transform: rotate(360deg);
    }
  }
  @keyframes bannerIn {
    from {
      opacity: 0;
      transform: translateY(-100%);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }
</style>
