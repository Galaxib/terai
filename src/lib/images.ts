export interface Attachment {
  id: string;
  name: string;
  mimeType: string;
  /** raw base64 (no data: prefix) */
  data: string;
  previewUrl: string;
  width: number;
  height: number;
  bytes: number;
}

const MAX_DIM = 1568;
const MAX_BYTES = 1_400_000;

let attachSeq = 1;

function uid() {
  return `att-${Date.now().toString(36)}-${attachSeq++}`;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file'));
    reader.readAsDataURL(blob);
  });
}

function approxBytes(base64: string) {
  return Math.floor((base64.length * 3) / 4);
}

async function encode(file: Blob, type: string, quality?: number): Promise<{ dataUrl: string; base64: string }> {
  const dataUrl = await blobToDataUrl(file);
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return { dataUrl, base64 };
}

/**
 * Turn a user-selected/pasted/dropped image into an attachment suitable for pi:
 * large screenshots/photos are downscaled and re-encoded to keep tokens and latency low.
 */
export async function fileToAttachment(file: File): Promise<Attachment | null> {
  if (!file.type.startsWith('image/')) return null;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }

  const srcW = bitmap.width;
  const srcH = bitmap.height;

  // Small PNGs (screenshots with text/alpha) and small GIFs are passed through untouched.
  if ((file.type === 'image/png' || file.type === 'image/gif') && file.size <= 600_000 && Math.max(srcW, srcH) <= MAX_DIM) {
    bitmap.close();
    const { base64 } = await encode(file, file.type);
    const previewUrl = URL.createObjectURL(file);
    return { id: uid(), name: file.name || 'pasted-image', mimeType: file.type, data: base64, previewUrl, width: srcW, height: srcH, bytes: file.size };
  }

  const scale = Math.min(1, MAX_DIM / Math.max(srcW, srcH));
  let w = Math.max(1, Math.round(srcW * scale));
  let h = Math.max(1, Math.round(srcH * scale));
  let quality = 0.86;
  let base64 = '';
  let mimeType = 'image/jpeg';
  let dataUrl = '';

  for (let attempt = 0; attempt < 5; attempt++) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    dataUrl = canvas.toDataURL(mimeType, quality);
    base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    if (approxBytes(base64) <= MAX_BYTES) break;
    if (quality > 0.6) quality -= 0.1;
    else {
      w = Math.max(1, Math.round(w * 0.8));
      h = Math.max(1, Math.round(h * 0.8));
    }
  }

  bitmap.close();

  return {
    id: uid(),
    name: file.name || 'pasted-image',
    mimeType,
    data: base64,
    previewUrl: dataUrl,
    width: w,
    height: h,
    bytes: approxBytes(base64),
  };
}

export async function filesToAttachments(files: File[]): Promise<Attachment[]> {
  const out: Attachment[] = [];
  for (const f of files) {
    try {
      const a = await fileToAttachment(f);
      if (a) out.push(a);
    } catch {
      // skip unreadable files
    }
  }
  return out;
}

/**
 * Decode a chosen profile photo into a reasonable-size data URL used as the
 * crop/position source (max 1600 px on the long edge).
 */
export async function fileToProfileSource(file: File): Promise<string | null> {
  // Don't trust file.type (OSes sometimes report '' for unusual extensions); try to decode
  // instead and fall back to an <img> element when createImageBitmap rejects the file.
  if (!file || file.size === 0) return null;
  let w0 = 0;
  let h0 = 0;
  let drawSource: CanvasImageSource | null = null;
  let release = () => {};
  try {
    const bitmap = await createImageBitmap(file);
    w0 = bitmap.width;
    h0 = bitmap.height;
    drawSource = bitmap;
    release = () => bitmap.close();
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Could not decode image'));
        img.src = url;
      });
      w0 = img.naturalWidth;
      h0 = img.naturalHeight;
      drawSource = img;
      release = () => URL.revokeObjectURL(url);
    } catch {
      URL.revokeObjectURL(url);
      return null;
    }
  }
  try {
    if (!w0 || !h0 || !drawSource) return null;
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * scale));
    const h = Math.max(1, Math.round(h0 * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    // JPEGs have no alpha: give them a white backing instead of black.
    if (file.type === 'image/jpeg' || file.type === '') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(drawSource, 0, 0, w, h);
    const keepPng = file.type === 'image/png' && file.size <= 2_500_000;
    return canvas.toDataURL(keepPng ? 'image/png' : 'image/jpeg', 0.92);
  } catch {
    return null;
  } finally {
    release();
  }
}

/** Square, downscaled avatar data URL from a user image. */
export async function fileToAvatarDataUrl(file: File): Promise<string | null> {
  if (!file.type.startsWith('image/')) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const side = Math.min(bitmap.width, bitmap.height);
    const sx = (bitmap.width - side) / 2;
    const sy = (bitmap.height - side) / 2;
    ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);
    bitmap.close();
    return canvas.toDataURL('image/jpeg', 0.88);
  } catch {
    return null;
  }
}

export function imageSrc(img: { data: string; mimeType: string }): string {
  return `data:${img.mimeType || 'image/png'};base64,${img.data}`;
}
