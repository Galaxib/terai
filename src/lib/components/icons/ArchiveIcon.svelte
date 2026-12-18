<script lang="ts">
  let { size = 16, up = false }: { size?: number; up?: boolean } = $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="1.7"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  <rect x="3.5" y="4.4" width="17" height="4.3" rx="1.1" />
  <path d="M5.2 8.7v9.1c0 .77.62 1.4 1.4 1.4h10.8c.77 0 1.4-.63 1.4-1.4V8.7" />
  {#if up}
    <path d="M12 16.4v-4.9" />
    <path d="M9.7 13.8 12 11.5l2.3 2.3" />
  {:else}
    <path d="M9.3 12.8h5.4" />
  {/if}
</svg>
