<script lang="ts">
  let { size = 16 }: { size?: number } = $props();
</script>

<svg class="proc-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <g class="rotor">
    <path
      d="M12 3.2 A8.8 8.8 0 0 1 20.67 13.53"
      stroke="currentColor"
      stroke-width="2.2"
      stroke-linecap="round"
    />
    <path
      d="M12 20.8 A8.8 8.8 0 0 1 3.33 10.47"
      stroke="currentColor"
      stroke-opacity="0.48"
      stroke-width="2.2"
      stroke-linecap="round"
    />
    <circle cx="20.1" cy="15.4" r="1.15" fill="currentColor" />
  </g>
  <rect class="core" x="9.3" y="9.3" width="5.4" height="5.4" rx="1.4" fill="currentColor" />
</svg>

<style>
  .proc-icon {
    display: block;
    flex: none;
    color: var(--run-accent, var(--accent));
  }
  .rotor {
    transform-origin: 12px 12px;
    animation: procSpin 1.15s linear infinite;
  }
  .core {
    transform-box: fill-box;
    transform-origin: center;
    animation: procCore 0.575s ease-in-out infinite;
  }
  @keyframes procSpin {
    to {
      transform: rotate(360deg);
    }
  }
  @keyframes procCore {
    0%,
    100% {
      transform: scale(0.8);
      opacity: 0.5;
    }
    50% {
      transform: scale(1.1);
      opacity: 1;
    }
  }
</style>
