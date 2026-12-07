// Generates the only image files Koi uses: a pixel koi icon.
//   assets/koi.ico  (16, 24, 32, 48, 64, 128, 256 - PNG-compressed entries)
//   assets/koi.png  (256x256, for the installer / about)
// Pure Node: hand-rolled PNG + ICO writer, no dependencies.
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// ---------- tiny PNG encoder ----------
const CRC = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- the pixel koi ----------
// Kohaku koi seen from above, swimming diagonally (head top-right).
const COL = {
  outline: [58, 22, 18, 255],
  white: [255, 247, 236, 255],
  shade: [226, 214, 200, 255],
  red: [226, 58, 38, 255],
  redDark: [176, 36, 26, 255],
  fin: [255, 214, 200, 235],
  finTip: [232, 96, 70, 235],
  eye: [20, 14, 14, 255],
};

function koiPixel(size, x, y) {
  // pixel centre -> normalised -> rotate -45deg into fish space (u along body 0 tail..1 head, v across)
  const nx = (x + 0.5) / size, ny = (y + 0.5) / size;
  const cx = nx - 0.5, cy = ny - 0.5;
  const a = Math.PI / 4;
  // body axis points from bottom-left to top-right
  let u = (cx * Math.cos(a) - cy * Math.sin(a)) / 1.02 + 0.52;
  let v = (cx * Math.sin(a) + cy * Math.cos(a)) * 1.05;
  // gentle S-bend so it reads as swimming
  v += 0.05 * Math.sin((u - 0.15) * Math.PI * 1.6);

  // body
  if (u > 0.2 && u < 0.95) {
    const t = (u - 0.2) / 0.75; // 0 tail end .. 1 nose
    let hw = 0.165 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.04)), 0.75);
    if (t > 0.85) hw *= 1 - (t - 0.85) * 2.2;
    if (Math.abs(v) < hw) {
      const edge = Math.abs(v) / hw;
      // eyes
      if (t > 0.8 && t < 0.88 && edge > 0.45 && edge < 0.8) return 'eye';
      // red patches: big on back, one on the head
      const patchA = t > 0.22 && t < 0.5 && v > -0.08;
      const patchB = t > 0.6 && t < 0.86 && v < 0.07;
      if (patchA || patchB) return edge > 0.78 ? 'redDark' : 'red';
      return edge > 0.8 ? 'shade' : 'white';
    }
    // pectoral fins
    if (t > 0.62 && t < 0.75 && Math.abs(v) < hw + 0.09 && Math.abs(v) > hw) {
      return Math.abs(v) > hw + 0.055 ? 'finTip' : 'fin';
    }
  }
  // tail fan
  if (u > 0.02 && u <= 0.22) {
    const spread = 0.03 + (0.22 - u) * 0.85;
    if (Math.abs(v) < spread && !(u < 0.09 && Math.abs(v) < 0.05)) {
      return u < 0.1 ? 'finTip' : 'fin';
    }
  }
  return null;
}

function render(size) {
  const grid = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) grid.push(koiPixel(size, x, y));
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      let k = grid[i];
      if (!k) {
        // outline: transparent pixel touching the fish
        const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
          const xx = x + dx, yy = y + dy;
          return xx >= 0 && yy >= 0 && xx < size && yy < size && grid[yy * size + xx];
        });
        if (nb) k = 'outline';
      }
      if (k) COL[k].forEach((c, j) => (buf[i * 4 + j] = c));
    }
  }
  return buf;
}

function upscale(src, s, f) {
  const d = s * f, out = Buffer.alloc(d * d * 4);
  for (let y = 0; y < d; y++) for (let x = 0; x < d; x++) {
    const si = (((y / f) | 0) * s + ((x / f) | 0)) * 4;
    src.copy(out, (y * d + x) * 4, si, si + 4);
  }
  return out;
}

const images = [];
images.push([16, png(16, render(16))]);
images.push([24, png(24, render(24))]);
const base32 = render(32);
images.push([32, png(32, base32)]);
images.push([48, png(48, render(48))]);
images.push([64, png(64, upscale(base32, 32, 2))]);
images.push([128, png(128, upscale(base32, 32, 4))]);
images.push([256, png(256, upscale(base32, 32, 8))]);

// ---------- ICO container ----------
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
const entries = [];
let offset = 6 + 16 * images.length;
for (const [s, data] of images) {
  const e = Buffer.alloc(16);
  e[0] = s >= 256 ? 0 : s; e[1] = s >= 256 ? 0 : s; e[2] = 0; e[3] = 0;
  e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
  e.writeUInt32LE(data.length, 8); e.writeUInt32LE(offset, 12);
  offset += data.length;
  entries.push(e);
}
const outDir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'koi.ico'), Buffer.concat([header, ...entries, ...images.map((i) => i[1])]));
fs.writeFileSync(path.join(outDir, 'koi.png'), images[images.length - 1][1]);
console.log('icons written to', outDir);
