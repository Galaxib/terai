<script lang="ts">
  let {
    name = 'T',
    image = null,
    size = 40,
    dot = null,
    bot = false,
  }: {
    name?: string;
    image?: string | null;
    size?: number;
    dot?: 'online' | 'idle' | 'offline' | null;
    bot?: boolean;
  } = $props();

  let letter = $derived((name || '?').trim().charAt(0).toUpperCase() || '?');
  let failedUrl = $state<string | null>(null);
  let showImage = $derived(!!image && failedUrl !== image);
</script>

<div
  class="avatar"
  class:has-image={showImage}
  style="width:{size}px;height:{size}px"
  aria-hidden="true"
>
  {#if showImage && image}
    <img src={image} alt={name} draggable="false" onerror={() => (failedUrl = image)} />
  {:else}
    <span class="avatar-letter" style="font-size:{Math.round(size * 0.42)}px">{letter}</span>
  {/if}
  {#if bot}
    <span class="avatar-bot" style="width:{Math.max(14, Math.round(size * 0.4))}px;height:{Math.max(14, Math.round(size * 0.4))}px">
      <svg viewBox="0 0 24 24" width="70%" height="70%" fill="currentColor" aria-hidden="true">
        <path d="M12 2a1.2 1.2 0 0 1 1.2 1.2V5h3.3A4.5 4.5 0 0 1 21 9.5v6A4.5 4.5 0 0 1 16.5 20h-9A4.5 4.5 0 0 1 3 15.5v-6A4.5 4.5 0 0 1 7.5 5h3.3V3.2A1.2 1.2 0 0 1 12 2Zm-3.2 8.2a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2Zm6.4 0a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2Z" />
      </svg>
    </span>
  {/if}
  {#if dot}
    <span class="presence {dot}" style="width:{Math.max(11, Math.round(size * 0.32))}px;height:{Math.max(11, Math.round(size * 0.32))}px"></span>
  {/if}
</div>

<style>
  .avatar {
    position: relative;
    flex: none;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: var(--avatar-bg);
    color: var(--text);
    font-weight: 650;
    user-select: none;
    border: 1px solid var(--avatar-border);
  }
  .avatar img {
    width: 100%;
    height: 100%;
    border-radius: 50%;
    object-fit: cover;
    display: block;
  }
  .avatar-letter {
    line-height: 1;
    transform: translateY(-0.5px);
    letter-spacing: 0;
  }
  .presence {
    position: absolute;
    right: -2px;
    bottom: -2px;
    border-radius: 50%;
    background: var(--bg-header);
    box-sizing: border-box;
    border: 2px solid var(--bg-header);
    transition: background-color 0.2s var(--ease);
  }
  .presence.online {
    background: var(--accent);
  }
  .presence.idle {
    background: var(--text-3);
  }
  .presence.offline {
    background: transparent;
    box-shadow: inset 0 0 0 2px var(--text-4);
  }
  .avatar-bot {
    position: absolute;
    right: -3px;
    bottom: -3px;
    border-radius: 50%;
    background: var(--accent);
    color: var(--accent-fg);
    display: grid;
    place-items: center;
    border: 2px solid var(--bg-chat);
    box-sizing: border-box;
  }
</style>
