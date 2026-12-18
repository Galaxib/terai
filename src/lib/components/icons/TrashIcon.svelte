<script lang="ts">
  let { size = 16 }: { size?: number } = $props();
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
  <path d="M4 7h16" />
  <path d="M9.4 7V5.3c0-.72.58-1.3 1.3-1.3h2.6c.72 0 1.3.58 1.3 1.3V7" />
  <path d="M6.3 7l.82 11.05c.06.8.72 1.4 1.52 1.4h6.72c.8 0 1.46-.6 1.52-1.4L17.7 7" />
  <path d="M10.1 11v4.8" />
  <path d="M13.9 11v4.8" />
</svg>
