// Generates the TerAI monochrome app icon (1024x1024 PNG) with no dependencies.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SIZE = 1024;
const SS = 3; // supersampling factor per axis

const BG = [26, 26, 30];        // #1A1A1E
const BORDER = [58, 58, 64];    // #3A3A40
const FG = [84, 190, 255];      // #54BEFF

function insideRoundRect(x, y, rx, ry, rw, rh, r) {
  const cx = Math.max(rx + r, Math.min(x, rx + rw - r));
  const cy = Math.max(ry + r, Math.min(y, ry + rh - r));
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r + 1e-9;
}

function sample(x, y) {
  // background tile with a subtle lighter rim
  if (!insideRoundRect(x, y, 16, 16, SIZE - 32, SIZE - 32, 220)) return null;
  const inRim = !insideRoundRect(x, y, 26, 26, SIZE - 52, SIZE - 52, 212);
  if (inRim) return BORDER;
  // "T" glyph: pill-shaped crossbar + stem
  const inBar = insideRoundRect(x, y, 254, 252, 516, 132, 66);
  const inStem = insideRoundRect(x, y, 446, 300, 132, 486, 66);
  if (inBar || inStem) return FG;
  return BG;
}

const rgba = Buffer.alloc(SIZE * SIZE * 4);
const inv = 1 / (SS * SS);

for (let py = 0; py < SIZE; py++) {
  for (let px = 0; px < SIZE; px++) {
    let r = 0, g = 0, b = 0, opaque = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const x = px + (sx + 0.5) / SS;
        const y = py + (sy + 0.5) / SS;
        const c = sample(x, y);
        if (c) {
          r += c[0]; g += c[1]; b += c[2]; opaque++;
        }
      }
    }
    const i = (py * SIZE + px) * 4;
    if (opaque === 0) {
      rgba[i] = rgba[i + 1] = rgba[i + 2] = rgba[i + 3] = 0;
    } else {
      rgba[i] = Math.round(r / opaque);
      rgba[i + 1] = Math.round(g / opaque);
      rgba[i + 2] = Math.round(b / opaque);
      rgba[i + 3] = Math.round(opaque * inv * 255);
    }
  }
}

// --- minimal PNG writer ---
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8;  // bit depth
ihdr[9] = 6;  // RGBA
ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

const stride = SIZE * 4 + 1;
const raw = Buffer.alloc(stride * SIZE);
for (let y = 0; y < SIZE; y++) {
  raw[y * stride] = 0; // filter: none
  rgba.copy(raw, y * stride + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '..', 'src-tauri', 'icon.png');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, png);
console.log(`wrote ${out} (${png.length} bytes)`);
