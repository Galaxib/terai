<script lang="ts">
  import { PanelLeft, Folder, Cpu, Gauge, ChevronDown, Eye, EyeOff } from '@lucide/svelte';
  import Avatar from './Avatar.svelte';
  import UsageTube from './UsageTube.svelte';
  import ThinkingIcon from './icons/ThinkingIcon.svelte';
  import ProcessingIcon from './icons/ProcessingIcon.svelte';
  import { app } from '../state.svelte';
  import { toggleSidebar, toggleMessagesHidden, changeWorkspaceDialog, openPicker } from '../session';

  let folderName = $derived.by(() => {
    const p = app.currentCwd || app.workspace || '';
    const parts = p.split(/[\\/]+/).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : 'Workspace';
  });

  let modelName = $derived(
    app.model && app.model.provider !== 'unknown' && app.model.id !== 'unknown'
      ? app.model.name || app.model.id
      : 'No model',
  );
  let connected = $derived(app.connected && !app.connectionError);
  let runningTool = $derived.by(() => {
    const list = Object.values(app.toolExec || {}).filter((x: any) => x && x.status === 'running') as any[];
    return list.length ? list[list.length - 1] : null;
  });
</script>

<header class="chat-header">
  <button class="icon-btn" onclick={toggleSidebar} title={app.sidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'} aria-label="Toggle sidebar">
    <PanelLeft size={19} />
  </button>

  <button
    class="icon-btn"
    class:active-toggle={app.messagesHidden}
    onclick={toggleMessagesHidden}
    title={app.messagesHidden ? 'Show messages' : 'Hide messages'}
    aria-label={app.messagesHidden ? 'Show messages' : 'Hide messages'}
  >
    {#if app.messagesHidden}<Eye size={19} />{:else}<EyeOff size={19} />{/if}
  </button>

  <div class="head-id">
    <Avatar name={app.assistantName} image={app.settings.avatarDataUrl} size={32} dot={connected ? 'online' : 'offline'} />
    <div class="head-text">
      <div class="head-name">{app.assistantName}</div>
      <div class="head-status" class:active={app.isStreaming || app.isCompacting}>
        {#if app.isStreaming}
          <span class="status-ico" aria-hidden="true">{#if runningTool}<ProcessingIcon size={14} />{:else}<ThinkingIcon size={14} />{/if}</span>
          <span>{runningTool ? 'working…' : 'thinking…'}</span>
        {:else if app.isCompacting}
          <span class="status-ico" aria-hidden="true"><ProcessingIcon size={14} /></span>
          <span>compacting…</span>
        {:else if connected}
          <span>Online</span>
        {:else}
          <span>Offline</span>
        {/if}
      </div>
    </div>
  </div>

  <div class="head-spacer"></div>

  <div class="head-tools">
    <button class="chip" onclick={changeWorkspaceDialog} title="Workspace folder: {app.currentCwd || app.workspace}" aria-label="Workspace folder: {app.currentCwd || app.workspace}. Change workspace">
      <Folder size={14} />
      <span class="chip-text">{folderName}</span>
      <span class="chip-caret"><ChevronDown size={12} /></span>
    </button>

    <button class="chip" onclick={() => openPicker({ type: 'model' })} title="Model: {modelName}" aria-label="Model: {modelName}. Change model">
      <Cpu size={14} />
      <span class="chip-text">{modelName}</span>
      <span class="chip-caret"><ChevronDown size={12} /></span>
    </button>

    <button class="chip chip-effort" onclick={() => openPicker({ type: 'thinking' })} title="Thinking effort: {app.thinkingLevel}" aria-label="Thinking effort: {app.thinkingLevel}. Change effort">
      <Gauge size={14} />
      <span class="chip-level">{app.thinkingLevel}</span>
      <span class="chip-caret"><ChevronDown size={12} /></span>
    </button>

    <UsageTube />
  </div>
</header>

<style>
  .chat-header {
    height: 52px;
    flex: none;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 14px 0 10px;
    background: var(--bg-header);
    border-bottom: 1px solid var(--border-soft);
    position: relative;
    z-index: 10;
  }
  .icon-btn {
    width: 34px;
    height: 34px;
    display: grid;
    place-items: center;
    border-radius: 8px;
    color: var(--text-3);
    flex: none;
    transition:
      background-color 0.15s var(--ease),
      color 0.15s var(--ease);
  }
  .icon-btn:hover {
    background: var(--bg-surface);
    color: var(--text);
  }
  .icon-btn.active-toggle {
    background: var(--bg-surface);
    color: var(--text-strong);
  }
  .icon-btn:active {
    transform: scale(0.94);
  }
  .head-id {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .head-text {
    display: flex;
    flex-direction: column;
    line-height: 1.25;
    min-width: 0;
  }
  .head-name {
    font-size: 14.5px;
    font-weight: 650;
    color: var(--text-strong);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .head-status {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 11.5px;
    color: var(--text-3);
    white-space: nowrap;
  }
  .head-status.active {
    color: var(--text);
  }
  .status-ico {
    display: inline-flex;
    align-items: center;
    flex: none;
  }
  .status-dots {
    display: inline-flex;
    align-items: flex-end;
    gap: 2px;
    height: 7px;
  }
  .status-dots i {
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: var(--text-strong);
    animation: dotBounce 1.15s infinite ease-in-out;
  }
  .status-dots i:nth-child(2) {
    animation-delay: 0.14s;
  }
  .status-dots i:nth-child(3) {
    animation-delay: 0.28s;
  }
  .head-spacer {
    flex: 1;
    min-width: 8px;
  }
  .head-tools {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
    min-width: 0;
  }

  .chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 28px;
    padding: 0 6px;
    border-radius: 7px;
    color: var(--text-3);
    font-size: 12.5px;
    border: 1px solid transparent;
    transition:
      background-color 0.15s var(--ease),
      color 0.15s var(--ease),
      border-color 0.15s var(--ease);
    min-width: 0;
  }
  .chip:hover {
    background: var(--bg-surface);
    color: var(--text);
    border-color: var(--border);
  }
  .chip:active {
    transform: scale(0.97);
  }
  .chip-text {
    max-width: 150px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--text-2);
  }
  .chip:hover .chip-text {
    color: var(--text);
  }
  .chip-level {
    color: var(--text-2);
  }
  .chip:hover .chip-level {
    color: var(--text);
  }
  .chip-caret {
    display: inline-flex;
    color: var(--text-4);
    flex: none;
  }
  @media (max-width: 900px) {
    .head-tools .chip:first-child {
      display: none;
    }
  }
</style>
