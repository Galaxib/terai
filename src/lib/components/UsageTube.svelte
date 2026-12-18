<script lang="ts">
  import { app } from '../state.svelte';
  import { showSessionCard, fmtNum } from '../session';

  let usage = $derived.by(() => {
    const cu = app.stats?.contextUsage;
    const win = cu && typeof cu.contextWindow === 'number' && cu.contextWindow > 0 ? cu.contextWindow : null;
    const tokens = cu && typeof cu.tokens === 'number' ? cu.tokens : null;
    // Only trust tokens / contextWindow: right after compaction tokens is null even though
    // a stale percent may still be around, so that state must render as "unknown" instead.
    let raw: number | null = null;
    if (win && tokens != null) raw = (tokens / win) * 100;
    return { win, tokens, raw };
  });

  let rawPct = $derived(usage.raw == null || !isFinite(usage.raw) ? null : usage.raw);
  let pct = $derived(rawPct == null ? null : Math.max(0, Math.min(100, rawPct)));
  let level = $derived(pct == null ? 'unknown' : pct >= 80 ? 'high' : pct >= 50 ? 'mid' : 'low');
  // tiny visual floor so very small usage still shows a sliver of liquid
  let fillPct = $derived(pct == null || pct <= 0 ? 0 : Math.max(4, pct));

  let title = $derived.by(() => {
    if (rawPct == null) return 'Session usage unavailable';
    const parts = [`${Math.round(rawPct)}% context used`];
    if (usage.tokens != null && usage.win) parts.push(`~${fmtNum(usage.tokens)} / ${fmtNum(usage.win)} tokens`);
    if (typeof app.stats?.cost === 'number') parts.push(`$${app.stats.cost.toFixed(4)} session cost`);
    return parts.join(' · ');
  });

  let ariaLabel = $derived(`${title}. Click for session details.`);
</script>

<div class="usage-wrap">
  <button class="usage-btn {level}" type="button" onclick={() => void showSessionCard()} aria-label={ariaLabel}>
    <span class="tube" aria-hidden="true">
      {#if fillPct > 0}
        <span class="liquid" style="height:{fillPct}%">
          <span class="wave wave-a" aria-hidden="true">
            <svg viewBox="0 0 120 8" preserveAspectRatio="none">
              <path d="M0 4 Q15 0.6 30 4 T60 4 T90 4 T120 4 V8 H0 Z" fill="currentColor" />
            </svg>
          </span>
          <span class="wave wave-b" aria-hidden="true">
            <svg viewBox="0 0 120 8" preserveAspectRatio="none">
              <path d="M0 4 Q15 0.6 30 4 T60 4 T90 4 T120 4 V8 H0 Z" fill="currentColor" />
            </svg>
          </span>
          <span class="bubbles" aria-hidden="true">
            <i class="bubble b1"></i>
            <i class="bubble b2"></i>
            <i class="bubble b3"></i>
          </span>
        </span>
      {/if}
    </span>
    <span class="nub" aria-hidden="true"></span>
  </button>

  <div class="usage-tip" role="tooltip">
    <div class="tip-main">{title}</div>
    <div class="tip-sub">Click for session details</div>
  </div>
</div>

<style>
  .usage-wrap {
    position: relative;
    display: inline-flex;
    align-items: center;
    flex: none;
  }
  .usage-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 28px;
    min-width: 28px;
    padding: 0 7px;
    border-radius: 6px;
    border: 1px solid transparent;
    --usage-color: var(--usage-low);
    transition:
      background-color 0.15s var(--ease),
      border-color 0.15s var(--ease),
      transform 0.15s var(--ease);
  }
  .usage-btn.low {
    --usage-color: var(--usage-low);
  }
  .usage-btn.mid {
    --usage-color: var(--usage-mid);
  }
  .usage-btn.high {
    --usage-color: var(--usage-high);
  }
  .usage-btn.unknown {
    --usage-color: transparent;
  }
  .usage-btn:hover {
    background: var(--bg-surface);
    border-color: var(--border);
  }
  .usage-btn:active {
    transform: scale(0.96);
  }

  /* battery-shaped tube — ~26% of the original 42×22 footprint */
  .tube {
    position: relative;
    display: block;
    width: 15px;
    height: 8.2px;
    border-radius: 3px;
    border: 1px solid var(--usage-outline);
    background: var(--usage-track);
    overflow: hidden;
    box-sizing: border-box;
    transition:
      border-color 0.35s ease,
      background-color 0.35s ease;
  }
  .usage-btn.mid .tube {
    border-color: color-mix(in srgb, var(--usage-mid) 45%, var(--usage-outline));
  }
  .usage-btn.high .tube {
    border-color: color-mix(in srgb, var(--usage-high) 60%, var(--usage-outline));
  }
  .usage-btn.unknown .tube {
    border-color: var(--text-4);
  }
  .nub {
    width: 1px;
    height: 4px;
    margin-left: 0;
    border-radius: 0 1px 1px 0;
    background: var(--usage-color, var(--usage-outline));
    flex: none;
    transition: background-color 0.4s ease;
  }
  .usage-btn.unknown .nub {
    background: var(--text-4);
  }

  .liquid {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    background: var(--usage-color);
    color: var(--usage-color);
    transition:
      height 0.65s cubic-bezier(0.2, 0.8, 0.2, 1),
      background-color 0.45s ease;
    will-change: height;
  }
  .wave {
    position: absolute;
    left: 0;
    top: -1.65px;
    height: 3.3px;
    width: 200%;
    display: block;
    pointer-events: none;
  }
  .wave svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .wave-a {
    animation: waveFlow 3.1s linear infinite;
    opacity: 1;
  }
  .wave-b {
    top: -1px;
    opacity: 0.38;
    animation: waveFlowReverse 4.4s linear infinite;
  }
  @keyframes waveFlow {
    from {
      transform: translateX(0);
    }
    to {
      transform: translateX(-50%);
    }
  }
  @keyframes waveFlowReverse {
    from {
      transform: translateX(-50%);
    }
    to {
      transform: translateX(0);
    }
  }

  .bubbles {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .bubble {
    position: absolute;
    bottom: 0.5px;
    width: 1px;
    height: 1px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--usage-color) 76%, white);
    opacity: 0;
    animation: bubbleRise 2.8s ease-in infinite;
  }
  .b1 {
    left: 22%;
    animation-delay: 0s;
  }
  .b2 {
    left: 52%;
    width: 0.8px;
    height: 0.8px;
    animation-delay: 1.05s;
    animation-duration: 3.3s;
  }
  .b3 {
    left: 74%;
    animation-delay: 1.9s;
    animation-duration: 2.5s;
  }
  @keyframes bubbleRise {
    0% {
      transform: translateY(0) scale(0.7);
      opacity: 0;
    }
    18% {
      opacity: 0.6;
    }
    80% {
      opacity: 0.35;
    }
    100% {
      transform: translateY(-5.2px) scale(1.05);
      opacity: 0;
    }
  }


  /* tooltip */
  .usage-tip {
    position: absolute;
    top: calc(100% + 7px);
    right: 0;
    z-index: 60;
    background: var(--bg-overlay);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 8px 13px;
    box-shadow: 0 10px 30px var(--shadow);
    opacity: 0;
    visibility: hidden;
    transform: translateY(-4px);
    transition:
      opacity 0.14s var(--ease),
      transform 0.14s var(--ease),
      visibility 0s linear 0.14s;
    pointer-events: none;
    white-space: nowrap;
    width: max-content;
    display: flex;
    align-items: center;
    gap: 11px;
    line-height: 1.35;
  }
  .usage-wrap:hover .usage-tip,
  .usage-btn:focus-visible + .usage-tip {
    opacity: 1;
    visibility: visible;
    transform: none;
    transition:
      opacity 0.14s var(--ease),
      transform 0.14s var(--ease),
      visibility 0s;
  }
  .tip-main {
    font-size: 14px;
    color: var(--text);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .tip-sub {
    font-size: 12.5px;
    color: var(--text-3);
    padding-left: 11px;
    border-left: 1px solid var(--border);
    white-space: nowrap;
  }
</style>
