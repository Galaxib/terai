<script lang="ts">
  import { fly } from 'svelte/transition';
  import { Plus, Settings, MessageSquarePlus, ChevronRight, Ellipsis } from '@lucide/svelte';
  import Avatar from './Avatar.svelte';
  import ContextMenu from './ContextMenu.svelte';
  import ArchiveIcon from './icons/ArchiveIcon.svelte';
  import { app } from '../state.svelte';
  import {
    newSession,
    switchSession,
    openPicker,
    archiveSession,
    unarchiveSession,
    requestDeleteSession,
    openTextPrompt,
    renameSessionTarget,
  } from '../session';
  import type { CtxMenuItem, SessionInfo } from '../types';

  let showArchived = $state(false);
  let ctxMenu = $state.raw<{ x: number; y: number; session: SessionInfo; archived: boolean } | null>(null);

  let visibleSessions = $derived(
    app.sessions.filter((s) => (s.messages > 0 || s.path === app.sessionFile) && !app.isArchived(s.path)),
  );

  let archivedSessions = $derived(
    app.sessions.filter((s) => (s.messages > 0 || s.path === app.sessionFile) && app.isArchived(s.path)),
  );

  let menuItems = $derived.by<CtxMenuItem[]>(() => {
    const m = ctxMenu;
    if (!m) return [];
    const s = m.session;
    if (m.archived) {
      return [
        {
          id: 'rename',
          label: 'Rename',
          icon: 'rename',
          onSelect: () => {
            closeSessionMenu();
            promptRenameSession(s);
          },
        },
        {
          id: 'unarchive',
          label: 'Unarchive',
          icon: 'unarchive',
          onSelect: () => {
            closeSessionMenu();
            unarchiveSession(s);
          },
        },
        {
          id: 'delete',
          label: 'Delete',
          icon: 'trash',
          danger: true,
          dividerBefore: true,
          onSelect: () => {
            closeSessionMenu();
            requestDeleteSession(s);
          },
        },
      ];
    }
    return [
      {
        id: 'rename',
        label: 'Rename',
        icon: 'rename',
        onSelect: () => {
          closeSessionMenu();
          promptRenameSession(s);
        },
      },
      {
        id: 'archive',
        label: 'Archive',
        icon: 'archive',
        onSelect: () => {
          closeSessionMenu();
          void archiveSession(s);
        },
      },
      {
        id: 'delete',
        label: 'Delete',
        icon: 'trash',
        danger: true,
        dividerBefore: true,
        onSelect: () => {
          closeSessionMenu();
          requestDeleteSession(s);
        },
      },
    ];
  });

  function openSessionMenu(e: MouseEvent, s: SessionInfo, archived: boolean) {
    e.preventDefault();
    e.stopPropagation();
    let x = e.clientX;
    let y = e.clientY;
    if (x === 0 && y === 0) {
      // keyboard context-menu key: anchor the menu to the focused row
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      x = Math.max(8, r.right - 190);
      y = r.bottom + 4;
    }
    ctxMenu = { x, y, session: s, archived };
  }

  function openRowMenu(e: MouseEvent, s: SessionInfo, archived: boolean) {
    e.preventDefault();
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    ctxMenu = {
      x: Math.max(8, r.right - 190),
      y: Math.min(window.innerHeight - 130, r.bottom + 4),
      session: s,
      archived,
    };
  }

  function closeSessionMenu() {
    ctxMenu = null;
  }

  function promptRenameSession(s: SessionInfo) {
    openTextPrompt({
      title: 'Rename conversation',
      label: 'Conversation name',
      value: s.name?.trim() || s.first_user?.trim() || '',
      placeholder: 'e.g. Fix login flow',
      confirmLabel: 'Rename',
      onSubmit: (v) => {
        const name = v.trim();
        if (name) void renameSessionTarget(s, name);
      },
    });
  }

  let userSubtitle = $derived(
    app.settings.userStatus?.trim() ||
      (app.model && app.model.provider !== 'unknown' && app.model.id !== 'unknown'
        ? app.model.name || app.model.id
        : app.connected
          ? 'No model'
          : 'Not connected'),
  );

  function sessionTitle(s: SessionInfo): string {
    if (s.name?.trim()) return s.name.trim();
    if (s.first_user?.trim()) return s.first_user.trim();
    return 'New chat';
  }

  function relTime(ms: number): string {
    if (!ms) return '';
    const d = new Date(ms);
    const now = new Date();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round((startToday - startDay) / 86400000);
    if (diffDays === 0) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 7) return d.toLocaleDateString(undefined, { weekday: 'short' });
    return d.toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' });
  }
</script>

{#snippet sessionRow(s: SessionInfo, archived: boolean)}
  <div class="session-row">
    <button
      class="session-item"
      class:active={s.path === app.sessionFile}
      class:archived
      aria-current={s.path === app.sessionFile ? 'true' : undefined}
      aria-label={`${sessionTitle(s)}. ${relTime(s.updated_ms)}. ${s.preview || ''}`}
      onclick={() => switchSession(s.path)}
      oncontextmenu={(e) => openSessionMenu(e, s, archived)}
      title={s.preview || sessionTitle(s)}
    >
      <span class="session-indicator" aria-hidden="true"></span>
      <Avatar name={app.assistantName} image={app.settings.avatarDataUrl} size={34} />
      <div class="session-meta">
        <div class="session-top">
          <span class="session-title">{sessionTitle(s)}</span>
          <span class="session-time">{relTime(s.updated_ms)}</span>
        </div>
        <div class="session-preview">{s.preview || 'No messages yet'}</div>
      </div>
    </button>
    <button
      class="session-more"
      type="button"
      aria-label="More options for {sessionTitle(s)}"
      aria-haspopup="menu"
      title="More options"
      onclick={(e) => openRowMenu(e, s, archived)}
    >
      <Ellipsis size={15} />
    </button>
  </div>
{/snippet}

<aside class="sidebar" class:collapsed={app.sidebarCollapsed} inert={app.sidebarCollapsed || undefined} aria-hidden={app.sidebarCollapsed ? 'true' : undefined}>
  <div class="sidebar-inner">
    <div class="side-brand">
      <span class="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round">
          <path d="M5 6.5h14M12 6.5v11.5" />
        </svg>
      </span>
      <span class="brand-name">TerAI</span>
      <span class="brand-ver">v0.1</span>
    </div>

    <div class="side-actions">
      <button class="new-chat" onclick={() => newSession()} title="Start a new conversation">
        <Plus size={16} />
        <span>New chat</span>
      </button>
    </div>

    <div class="side-label">Direct Messages</div>

    <div class="side-list">
      {#each visibleSessions as s (s.path)}
        {@render sessionRow(s, false)}
      {/each}

      {#if visibleSessions.length === 0 && archivedSessions.length === 0}
        <div class="side-empty">
          <MessageSquarePlus size={18} />
          <span>No conversations yet</span>
        </div>
      {/if}

      {#if archivedSessions.length > 0}
        <button
          class="archive-toggle"
          class:open={showArchived}
          onclick={() => (showArchived = !showArchived)}
          aria-expanded={showArchived}
          title="Show archived conversations"
        >
          <span class="at-chev"><ChevronRight size={13} /></span>
          <span class="at-ico"><ArchiveIcon size={14} /></span>
          <span class="at-label">Archived</span>
          <span class="at-count">{archivedSessions.length}</span>
        </button>
        {#if showArchived}
          <div class="archived-list" in:fly={{ y: -4, duration: 150 }}>
            {#each archivedSessions as s (s.path)}
              {@render sessionRow(s, true)}
            {/each}
          </div>
        {/if}
      {/if}
    </div>

    <div class="side-footer">
      <button class="side-user" onclick={() => openPicker({ type: 'settings' })} title="Settings">
        <Avatar name={app.userName} image={app.settings.userAvatarDataUrl} size={30} />
        <div class="side-user-meta">
          <span class="side-user-name">{app.userName}</span>
          <span class="side-user-sub">{userSubtitle}</span>
        </div>
        <span class="side-gear"><Settings size={16} /></span>
      </button>
    </div>
  </div>
</aside>

{#if ctxMenu}
  <ContextMenu x={ctxMenu.x} y={ctxMenu.y} items={menuItems} onclose={closeSessionMenu} />
{/if}

<style>
  .sidebar {
    width: 248px;
    flex: none;
    overflow: hidden;
    background: var(--bg-sidebar);
    border-right: 1px solid var(--border-soft);
    transition:
      width 0.24s var(--ease),
      border-color 0.24s var(--ease);
  }
  .sidebar.collapsed {
    width: 0;
    border-right-color: transparent;
  }
  .sidebar-inner {
    width: 248px;
    height: 100%;
    display: flex;
    flex-direction: column;
    transition: opacity 0.16s var(--ease);
  }
  .sidebar.collapsed .sidebar-inner {
    opacity: 0;
    pointer-events: none;
  }

  .side-brand {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 16px 16px 10px;
  }
  .brand-mark {
    width: 26px;
    height: 26px;
    border-radius: 8px;
    background: var(--accent);
    color: var(--accent-fg);
    display: grid;
    place-items: center;
    flex: none;
  }
  .brand-name {
    font-weight: 700;
    font-size: 16px;
    letter-spacing: -0.01em;
    color: var(--text-strong);
  }
  .brand-ver {
    font-size: 10.5px;
    color: var(--text-4);
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 1px 4px;
    margin-left: auto;
  }

  .side-actions {
    padding: 2px 10px 8px;
  }
  .new-chat {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    width: 100%;
    height: 36px;
    border-radius: 8px;
    background: var(--bg-surface);
    border: 1px solid var(--border);
    color: var(--text);
    font-size: 13.5px;
    font-weight: 600;
    transition:
      background-color 0.15s var(--ease),
      transform 0.15s var(--ease),
      border-color 0.15s var(--ease);
  }
  .new-chat:hover {
    background: var(--bg-raised);
    border-color: var(--border-strong);
  }
  .new-chat:active {
    transform: scale(0.98);
  }

  .side-label {
    padding: 10px 16px 6px;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--text-4);
  }

  .side-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 2px 8px 8px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .session-row {
    position: relative;
    display: flex;
    flex: none;
    width: 100%;
    min-width: 0;
    max-width: 100%;
  }
  .session-more {
    position: absolute;
    right: 6px;
    top: 50%;
    transform: translateY(-50%);
    width: 24px;
    height: 24px;
    display: grid;
    place-items: center;
    border-radius: 6px;
    color: var(--text-3);
    opacity: 0;
    pointer-events: none;
    transition:
      opacity 0.14s var(--ease),
      background-color 0.14s var(--ease),
      color 0.14s var(--ease);
  }
  .session-row:hover .session-more,
  .session-row:focus-within .session-more {
    opacity: 1;
    pointer-events: auto;
  }
  .session-more:hover,
  .session-more:focus-visible {
    background: var(--bg-active);
    color: var(--text-strong);
  }
  .session-row:hover .session-item:not(.active) {
    background: var(--bg-surface);
  }
  .session-row:hover .session-time,
  .session-row:focus-within .session-time {
    opacity: 0;
  }
  .session-item {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    flex: 1 1 0;
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
    padding: 7px 8px;
    border-radius: 8px;
    text-align: left;
    color: var(--text-2);
    transition:
      background-color 0.15s var(--ease),
      color 0.15s var(--ease);
  }
  .session-item:hover {
    background: var(--bg-surface);
    color: var(--text);
  }
  .session-item.active {
    background: var(--bg-active);
    color: var(--text-strong);
  }
  .session-item.archived {
    opacity: 0.72;
  }
  .session-item.archived:hover {
    opacity: 1;
  }
  .session-indicator {
    position: absolute;
    left: 0;
    top: 50%;
    width: 3px;
    height: 0;
    border-radius: 0 3px 3px 0;
    background: var(--accent);
    transform: translateY(-50%);
    transition: height 0.2s var(--ease);
  }
  .session-item.active .session-indicator {
    height: 24px;
  }
  .session-item :global(.avatar) {
    transition: transform 0.18s var(--ease);
  }
  .session-item:hover :global(.avatar) {
    transform: scale(1.04);
  }
  .session-meta {
    flex: 1;
    min-width: 0;
  }
  .session-top {
    display: flex;
    align-items: baseline;
    gap: 6px;
  }
  .session-title {
    flex: 1;
    min-width: 0;
    font-size: 13.5px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .session-time {
    font-size: 10.5px;
    color: var(--text-4);
    flex: none;
    transition: opacity 0.12s var(--ease);
  }
  .session-preview {
    font-size: 12px;
    color: var(--text-4);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    margin-top: 1px;
  }
  .side-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    color: var(--text-4);
    font-size: 12.5px;
    padding: 28px 10px;
  }

  .archive-toggle {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 8px 8px;
    margin-top: 4px;
    border-top: 1px solid var(--border-soft);
    border-radius: 0 0 8px 8px;
    color: var(--text-3);
    font-size: 12.5px;
    font-weight: 600;
    text-align: left;
    flex: none;
    transition:
      background-color 0.15s var(--ease),
      color 0.15s var(--ease);
  }
  .archive-toggle:hover {
    background: var(--bg-raised);
    color: var(--text);
  }
  .at-chev {
    display: inline-flex;
    color: var(--text-4);
    transition: transform 0.18s var(--ease);
    flex: none;
  }
  .archive-toggle.open .at-chev {
    transform: rotate(90deg);
  }
  .at-ico {
    display: inline-flex;
    color: var(--text-3);
    flex: none;
  }
  .at-label {
    flex: 1;
  }
  .at-count {
    font-size: 11px;
    font-weight: 700;
    color: var(--text-4);
    background: var(--bg-raised);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 1px 7px;
    line-height: 1.5;
  }
  .archived-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .side-footer {
    padding: 8px;
    border-top: 1px solid var(--border-soft);
  }
  .side-user {
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    padding: 6px 8px;
    border-radius: 8px;
    text-align: left;
    transition: background-color 0.15s var(--ease);
  }
  .side-user:hover {
    background: var(--bg-surface);
  }
  .side-user-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    line-height: 1.25;
  }
  .side-user-name {
    font-size: 13px;
    font-weight: 600;
    color: var(--text);
  }
  .side-user-sub {
    font-size: 11px;
    color: var(--text-4);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .side-gear {
    display: grid;
    place-items: center;
    color: var(--text-4);
    flex: none;
    transition:
      color 0.15s var(--ease),
      transform 0.25s var(--ease);
  }
  .side-user:hover .side-gear {
    color: var(--text);
    transform: rotate(30deg);
  }
</style>
