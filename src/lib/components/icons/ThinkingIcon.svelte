<script lang="ts">
  let { size = 18 }: { size?: number } = $props();
</script>

<svg
  class="think-icon"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  aria-hidden="true"
>
  <circle
    class="orbit"
    cx="12"
    cy="12"
    r="9.4"
    stroke="currentColor"
    stroke-width="1"
    stroke-dasharray="1.3 3.1"
    stroke-linecap="round"
  />
  <g class="spin-group">
    <path
      class="links"
      d="M12 5.4 L17.7 15.3 L6.3 15.3 Z"
      stroke="currentColor"
      stroke-width="1"
      stroke-linejoin="round"
      opacity="0.26"
    />
    <circle class="dot d1" cx="12" cy="5.4" r="2" fill="currentColor" />
    <circle class="dot d2" cx="17.7" cy="15.3" r="1.55" fill="currentColor" />
    <circle class="dot d3" cx="6.3" cy="15.3" r="1.55" fill="currentColor" />
  </g>
  <circle class="core" cx="12" cy="12" r="1.5" fill="currentColor" />
</svg>

<style>
  .think-icon {
    display: block;
    flex: none;
    overflow: visible;
    color: var(--think-accent, var(--accent));
  }
  .spin-group {
    transform-origin: 12px 12px;
    animation: thinkOrbit 3.2s linear infinite;
  }
  .orbit {
    transform-origin: 12px 12px;
    animation: thinkBreathe 2.6s ease-in-out infinite;
  }
  .dot {
    transform-box: fill-box;
    transform-origin: center;
    animation: thinkPulse 2.6s ease-in-out infinite;
  }
  .d1 {
    animation-delay: 0s;
  }
  .d2 {
    animation-delay: 0.86s;
  }
  .d3 {
    animation-delay: 1.72s;
  }
  .core {
    transform-box: fill-box;
    transform-origin: center;
    animation: thinkCore 2.6s ease-in-out infinite;
  }
  @keyframes thinkOrbit {
    to {
      transform: rotate(360deg);
    }
  }
  @keyframes thinkBreathe {
    0%,
    100% {
      transform: scale(0.93);
      opacity: 0.62;
    }
    50% {
      transform: scale(1.03);
      opacity: 1;
    }
  }
  @keyframes thinkPulse {
    0%,
    100% {
      opacity: 0.32;
      transform: scale(0.8);
    }
    35% {
      opacity: 1;
      transform: scale(1.2);
    }
    62% {
      opacity: 0.72;
      transform: scale(1);
    }
  }
  @keyframes thinkCore {
    0%,
    100% {
      opacity: 0.4;
      transform: scale(0.82);
    }
    50% {
      opacity: 1;
      transform: scale(1.12);
    }
  }
</style>
