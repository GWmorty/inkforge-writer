import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Generates crisp multi-resolution ICO (16/24/32/48/64 BMP DIB + 128/256 PNG)
// and 256x256 PNG in the original InkForge (墨枢) fountain-pen nib badge style.
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

function roundedRectSdf(px, py, cx, cy, hw, hh, rad) {
  const dx = Math.abs(px - cx) - hw + rad;
  const dy = Math.abs(py - cy) - hh + rad;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - rad;
}

function sampleIconAt256(px, py) {
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;

  const over = (sr, sg, sb, sa) => {
    const alpha = Math.min(1, Math.max(0, sa));
    if (alpha <= 0) return;
    const outA = alpha + a * (1 - alpha);
    if (outA <= 0) return;
    r = (sr * alpha + r * a * (1 - alpha)) / outA;
    g = (sg * alpha + g * a * (1 - alpha)) / outA;
    b = (sb * alpha + b * a * (1 - alpha)) / outA;
    a = outA;
  };

  // 1. Rounded deep indigo-slate badge background with subtle gradient
  const d = roundedRectSdf(px, py, 128, 128, 114, 114, 46);
  if (d < 1) {
    const aa = Math.min(1, Math.max(0, 0.5 - d));
    const t = (px * 0.45 + py * 0.55) / 256;
    over(24 + t * 24, 32 + t * 34, 54 + t * 62, aa);

    if (d > -4.5 && d < -1.5) {
      over(130, 175, 255, aa * 0.35);
    }
  }

  // 2. Stylized fountain pen nib in warm silver & accent blue
  const dx = px - 128;
  const dy = py - 128;
  const u = (dx + dy) * Math.SQRT1_2;
  const v = (-dx + dy) * Math.SQRT1_2;

  let halfW = 0;
  if (u >= -74 && u <= 16) {
    const p = (u + 74) / 90;
    halfW = 48 * Math.pow(p, 0.72);
  } else if (u > 16 && u <= 66) {
    const p = (u - 16) / 50;
    halfW = 48 * (1 - 0.48 * p);
  }

  if (halfW > 0) {
    const dist = Math.abs(v) - halfW;
    if (dist < 1) {
      const aa = Math.min(1, Math.max(0, 0.5 - dist));
      const isSlit = u < 4 && Math.abs(v) < 2.6;
      const holeDist = Math.hypot(u - 6, v);
      const isHole = holeDist < 10.5;
      if (!isSlit && !isHole) {
        const highlight = v < 0 ? 1 : 0.86;
        const nr = Math.min(255, (215 + (u + 74) * 0.2) * highlight);
        const ng = Math.min(255, (228 + (u + 74) * 0.14) * highlight);
        const nb = Math.min(255, 252 * highlight);
        over(nr, ng, nb, aa);
      } else if (holeDist < 10.5 && holeDist > 6.5) {
        over(108, 158, 255, aa * 0.85);
      }
    }
  }

  const dropDist = Math.hypot(px - 68, py - 188) - 10;
  if (dropDist < 1) {
    const aa = Math.min(1, Math.max(0, 0.5 - dropDist));
    over(108, 158, 255, aa);
  }

  return [r, g, b, a];
}

function renderIconRgba(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const ss = size <= 48 ? 4 : size <= 128 ? 2 : 1;
  const scale = 256 / size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accA = 0;

      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const px = (x + (sx + 0.5) / ss) * scale;
          const py = (y + (sy + 0.5) / ss) * scale;
          const [sr, sg, sb, sa] = sampleIconAt256(px, py);
          accR += sr * sa;
          accG += sg * sa;
          accB += sb * sa;
          accA += sa;
        }
      }

      const samples = ss * ss;
      const outA = accA / samples;
      const idx = (y * size + x) * 4;
      if (outA > 0) {
        rgba[idx] = Math.min(255, Math.round(accR / accA));
        rgba[idx + 1] = Math.min(255, Math.round(accG / accA));
        rgba[idx + 2] = Math.min(255, Math.round(accB / accA));
        rgba[idx + 3] = Math.min(255, Math.round(outA * 255));
      }
    }
  }

  return rgba;
}

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, pixels) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeBmpDib(width, height, rgba) {
  const headerSize = 40;
  const xorSize = width * height * 4;
  const andRowStride = Math.ceil(width / 32) * 4;
  const andSize = andRowStride * height;

  const buf = Buffer.alloc(headerSize + xorSize + andSize);
  buf.writeUInt32LE(headerSize, 0);
  buf.writeInt32LE(width, 4);
  buf.writeInt32LE(height * 2, 8);
  buf.writeUInt16LE(1, 12);
  buf.writeUInt16LE(32, 14);
  buf.writeUInt32LE(0, 16);
  buf.writeUInt32LE(xorSize + andSize, 20);

  let xorOffset = headerSize;
  for (let y = height - 1; y >= 0; y--) {
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      buf[xorOffset] = rgba[src + 2];
      buf[xorOffset + 1] = rgba[src + 1];
      buf[xorOffset + 2] = rgba[src];
      buf[xorOffset + 3] = rgba[src + 3];
      xorOffset += 4;
    }
  }

  const andBase = headerSize + xorSize;
  for (let y = height - 1; y >= 0; y--) {
    const dstRow = andBase + (height - 1 - y) * andRowStride;
    for (let x = 0; x < width; x++) {
      const alpha = rgba[(y * width + x) * 4 + 3];
      if (alpha === 0) {
        buf[dstRow + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }

  return buf;
}

function buildMultiResIco(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);

  const entries = [];
  let offset = 6 + frames.length * 16;

  for (const frame of frames) {
    const entry = Buffer.alloc(16);
    entry[0] = frame.size >= 256 ? 0 : frame.size;
    entry[1] = frame.size >= 256 ? 0 : frame.size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(frame.data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += frame.data.length;
  }

  return Buffer.concat([header, ...entries, ...frames.map((f) => f.data)]);
}

const buildDir = resolve(process.cwd(), 'build');
mkdirSync(buildDir, { recursive: true });

let png256Buf = null;
const icoFrames = ICO_SIZES.map((size) => {
  const rgba = renderIconRgba(size);
  if (size === 256) {
    png256Buf = encodePng(size, size, rgba);
    return { size, data: png256Buf };
  }
  if (size >= 128) {
    return { size, data: encodePng(size, size, rgba) };
  }
  return { size, data: encodeBmpDib(size, size, rgba) };
});

const icoBuf = buildMultiResIco(icoFrames);

writeFileSync(resolve(buildDir, 'icon.png'), png256Buf);
writeFileSync(resolve(buildDir, 'icon.ico'), icoBuf);
console.log(
  `[generate-icon] Generated build/icon.png (256x256) and multi-res build/icon.ico (${ICO_SIZES.join(', ')})`
);
