<script lang="ts">
  import { onMount } from 'svelte';
  import { X, RotateCcw, ZoomIn, ZoomOut, Check } from '@lucide/svelte';
  import Modal from './Modal.svelte';

  let {
    src,
    title = 'Position your photo',
    onApply,
    onCancel,
  }: {
    src: string;
    title?: string;
    onApply: (dataUrl: string) => void;
    onCancel: () => void;
  } = $props();

  const VIEW = 260; // preview diameter in CSS px
  const OUT = 256; // output avatar resolution
  const MIN_ZOOM = 1;
  const MAX_ZOOM = 3;

  let img = $state.raw<HTMLImageElement | null>(null);
  let iw = $state(0);
  let ih = $state(0);
  let zoom = $state(1);
  let tx = $state(0);
  let ty = $state(0);
  let dragging = $state(false);
  let failed = $state(false);

  let pointerId: number | null = null;
  let start = { x: 0, y: 0, tx: 0, ty: 0 };

  onMount(() => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      iw = image.naturalWidth;
      ih = image.naturalHeight;
      img = image;
      zoom = 1;
      tx = 0;
      ty = 0;
    };
    image.onerror = () => {
      failed = true;
    };
    image.src = src;
  });

  // "cover" scale so the photo always fills the circle at zoom 1
  let base = $derived(iw > 0 && ih > 0 ? Math.max(VIEW / iw, VIEW / ih) : 1);
  let dispW = $derived(iw * base * zoom);
  let dispH = $derived(ih * base * zoom);
  let imgStyle = $derived(
    `width:${dispW}px;height:${dispH}px;left:${VIEW / 2 - dispW / 2 + tx}px;top:${VIEW / 2 - dispH / 2 + ty}px;`,
  );

  function clampOffsets() {
    if (!iw || !ih) return;
    const mx = Math.max(0, (dispW - VIEW) / 2);
    const my = Math.max(0, (dispH - VIEW) / 2);
    tx = Math.min(mx, Math.max(-mx, tx));
    ty = Math.min(my, Math.max(-my, ty));
  }

  function setZoom(next: number) {
    zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
    clampOffsets();
  }

  function onSlider(e: Event) {
    const v = parseFloat((e.currentTarget as HTMLInputElement).value);
    if (!isFinite(v)) return;
    setZoom(v);
  }

  function onWheel(e: WheelEvent) {
    if (!img) return;
    e.preventDefault();
    setZoom(zoom * (e.deltaY < 0 ? 1.08 : 0.925));
  }

  function reset() {
    zoom = 1;
    tx = 0;
    ty = 0;
  }

  function onPointerDown(e: PointerEvent) {
    if (!img || failed) return;
    e.preventDefault();
    dragging = true;
    pointerId = e.pointerId;
    start = { x: e.clientX, y: e.clientY, tx, ty };
    const stage = e.currentTarget as HTMLElement;
    try {
      stage.setPointerCapture?.(e.pointerId);
    } catch {
      /* synthetic pointer events have no active pointer to capture */
    }
    stage.focus?.();
  }

  function onPointerMove(e: PointerEvent) {
    if (!dragging || e.pointerId !== pointerId) return;
    tx = start.tx + (e.clientX - start.x);
    ty = start.ty + (e.clientY - start.y);
    clampOffsets();
  }

  function onPointerUp(e: PointerEvent) {
    if (e.pointerId !== pointerId) return;
    dragging = false;
    pointerId = null;
  }

  function onStageKeydown(e: KeyboardEvent) {
    if (!img) return;
    const step = e.shiftKey ? 16 : 4;
    switch (e.key) {
      case 'ArrowLeft':
        tx -= step;
        break;
      case 'ArrowRight':
        tx += step;
        break;
      case 'ArrowUp':
        ty -= step;
        break;
      case 'ArrowDown':
        ty += step;
        break;
      case '+':
      case '=':
        setZoom(zoom + 0.08);
        return;
      case '-':
      case '_':
        setZoom(zoom - 0.08);
        return;
      default:
        return;
    }
    e.preventDefault();
    clampOffsets();
  }

  function apply() {
    if (!img || failed) return;
    const canvas = document.createElement('canvas');
    canvas.width = OUT;
    canvas.height = OUT;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const k = OUT / VIEW;
    const dw = dispW * k;
    const dh = dispH * k;
    const dx = OUT / 2 - dw / 2 + tx * k;
    const dy = OUT / 2 - dh / 2 + ty * k;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, dx, dy, dw, dh);
    onApply(canvas.toDataURL('image/png'));
  }
</script>

<Modal onclose={onCancel} width="384px" label={title}>
  <div class="crop">
    <div class="crop-head">
      <div class="crop-title">{title}</div>
      <button class="x-btn" onclick={onCancel} aria-label="Close"><X size={18} /></button>
    </div>

    <div class="crop-body">
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div
        class="stage"
        class:dragging
        class:empty={!img}
        style="width:{VIEW}px;height:{VIEW}px"
        role="application"
        aria-label="Photo position preview: drag or use arrow keys to reposition, plus and minus to zoom"
        tabindex="0"
        onpointerdown={onPointerDown}
        onpointermove={onPointerMove}
        onpointerup={onPointerUp}
        onpointercancel={onPointerUp}
        onwheel={onWheel}
        onkeydown={onStageKeydown}
      >
        {#if img}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <img class="stage-img" src={src} alt="" draggable="false" style={imgStyle} />
        {/if}
        {#if !img && !failed}
          <span class="stage-loading"><span class="mini-spinner"></span></span>
        {/if}
        {#if failed}
          <span class="stage-error">Could not load this image</span>
        {/if}
        <div class="stage-ring" aria-hidden="true"></div>
      </div>

      <div class="crop-hint">Drag to reposition · scroll or use the slider to zoom</div>

      <div class="zoom-row">
        <button class="zoom-ico" onclick={() => setZoom(zoom - 0.12)} title="Zoom out" aria-label="Zoom out">
          <ZoomOut size={15} />
        </button>
        <input
          class="zoom-range"
          type="range"
          min={MIN_ZOOM}
          max={MAX_ZOOM}
          step="0.01"
          value={zoom}
          oninput={onSlider}
          aria-label="Zoom"
        />
        <button class="zoom-ico" onclick={() => setZoom(zoom + 0.12)} title="Zoom in" aria-label="Zoom in">
          <ZoomIn size={15} />
        </button>
        <span class="zoom-val">{Math.round(zoom * 100)}%</span>
      </div>

      <div class="crop-actions">
        <button class="btn ghost small" onclick={reset} title="Center and reset zoom">
          <RotateCcw size={13} /> Reset
        </button>
        <div class="spacer"></div>
        <button class="btn ghost" onclick={onCancel}>Cancel</button>
        <button class="btn" onclick={apply} disabled={!img || failed}>
          <Check size={14} /> Apply
        </button>
      </div>
    </div>
  </div>
</Modal>

<style>
  .crop {
    display: flex;
    flex-direction: column;
  }
  .crop-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 16px 10px 18px;
  }
  .crop-title {
    font-size: 15px;
    font-weight: 650;
    color: var(--text-strong);
  }
  .x-btn {
    width: 30px;
    height: 30px;
    display: grid;
    place-items: center;
    border-radius: 7px;
    color: var(--text-4);
    transition:
      background-color 0.14s var(--ease),
      color 0.14s var(--ease);
  }
  .x-btn:hover {
    background: var(--bg-raised);
    color: var(--text-strong);
  }
  .crop-body {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 4px 18px 16px;
  }

  .stage {
    position: relative;
    border-radius: 50%;
    overflow: hidden;
    background: var(--bg-well);
    border: 1px solid var(--border-strong);
    cursor: grab;
    touch-action: none;
    outline: none;
    box-shadow:
      0 0 0 6px var(--bg-overlay),
      0 0 0 7px var(--border);
    margin: 8px 0 14px;
  }
  .stage:focus-visible {
    box-shadow:
      0 0 0 6px var(--bg-overlay),
      0 0 0 7px var(--focus-ring);
  }
  .stage.dragging {
    cursor: grabbing;
  }
  .stage.empty {
    cursor: default;
  }
  .stage-img {
    position: absolute;
    max-width: none;
    max-height: none;
    pointer-events: none;
    user-select: none;
    -webkit-user-drag: none;
  }
  .stage-ring {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-strong) 16%, transparent);
    pointer-events: none;
  }
  .stage-loading,
  .stage-error {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: var(--text-4);
    font-size: 12px;
    text-align: center;
    padding: 16px;
  }
  .mini-spinner {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    border: 2px solid color-mix(in srgb, var(--text-strong) 20%, transparent);
    border-top-color: var(--text-strong);
    animation: spin 0.7s linear infinite;
  }

  .crop-hint {
    font-size: 12px;
    color: var(--text-4);
    margin-bottom: 12px;
    text-align: center;
  }

  .zoom-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 8px 10px;
    background: var(--bg-well);
    border: 1px solid var(--border);
    border-radius: 9px;
    margin-bottom: 14px;
  }
  .zoom-ico {
    width: 24px;
    height: 24px;
    display: grid;
    place-items: center;
    border-radius: 6px;
    color: var(--text-3);
    flex: none;
    transition:
      background-color 0.14s var(--ease),
      color 0.14s var(--ease);
  }
  .zoom-ico:hover {
    background: var(--bg-raised);
    color: var(--text-strong);
  }
  .zoom-range {
    flex: 1;
    min-width: 0;
    accent-color: var(--accent);
    height: 4px;
    cursor: pointer;
  }
  .zoom-val {
    flex: none;
    width: 40px;
    text-align: right;
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
    color: var(--text-3);
  }

  .crop-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
  }
  .spacer {
    flex: 1;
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
      opacity 0.14s var(--ease);
  }
  .btn:hover {
    transform: translateY(-1px);
  }
  .btn:active {
    transform: scale(0.97);
  }
  .btn:disabled {
    opacity: 0.4;
    cursor: default;
    transform: none;
  }
  .btn.ghost {
    background: transparent;
    color: var(--text);
    border-color: var(--border-strong);
  }
  .btn.ghost:hover {
    background: var(--bg-raised);
  }
  .btn.small {
    font-size: 12px;
    padding: 6px 9px;
    border-radius: 6px;
  }
</style>
