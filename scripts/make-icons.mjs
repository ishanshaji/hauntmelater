// Writes the PNG app icons (180, 192 and 512 px) to public/ using only Node built-ins.
// Run with: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BG = [0x11, 0x15, 0x12]; // --ground in src/style.css
const GHOST = [0xe8, 0xec, 0xdc]; // --paper
const EYE = [0x11, 0x15, 0x12];
const SIZES = [180, 192, 512];
const SAMPLES = 4; // 4x4 supersampling for anti-aliased edges

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

// Shape test in unit coordinates. The ghost stays inside the central 80% circle,
// so the 512 px icon is safe to declare as maskable.
const LEFT = 0.3, RIGHT = 0.7, HEAD_Y = 0.42, HEAD_R = 0.2, HEM_Y = 0.7;
const SCALLOPS = 3, SCALLOP_R = (RIGHT - LEFT) / SCALLOPS / 2;

function inGhost(x, y) {
  if ((x - 0.5) ** 2 + (y - HEAD_Y) ** 2 <= HEAD_R ** 2) return true;
  if (x < LEFT || x > RIGHT || y < HEAD_Y) return false;
  if (y <= HEM_Y) return true;
  const k = Math.min(SCALLOPS - 1, Math.floor((x - LEFT) / (2 * SCALLOP_R)));
  const cx = LEFT + SCALLOP_R * (2 * k + 1);
  return (x - cx) ** 2 + (y - HEM_Y) ** 2 <= SCALLOP_R ** 2;
}

function inEye(x, y) {
  return [0.43, 0.57].some((ex) => ((x - ex) / 0.035) ** 2 + ((y - 0.42) / 0.05) ** 2 <= 1);
}

function colorAt(x, y) {
  if (!inGhost(x, y)) return BG;
  return inEye(x, y) ? EYE : GHOST;
}

export function makePng(size) {
  const raw = Buffer.alloc(size * (size * 3 + 1));
  let o = 0;
  for (let py = 0; py < size; py++) {
    raw[o++] = 0; // filter: none
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0];
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const c = colorAt((px + (sx + 0.5) / SAMPLES) / size, (py + (sy + 0.5) / SAMPLES) / size);
          sum[0] += c[0]; sum[1] += c[1]; sum[2] += c[2];
        }
      }
      for (const v of sum) raw[o++] = Math.round(v / (SAMPLES * SAMPLES));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of SIZES) {
  const file = fileURLToPath(new URL(`../public/icon-${size}.png`, import.meta.url));
  writeFileSync(file, makePng(size));
  console.log(`wrote public/icon-${size}.png`);
}
