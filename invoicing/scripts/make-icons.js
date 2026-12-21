// Generates icon-192.png and icon-512.png (green square, white "JM") with no dependencies.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const J = [
  '..###',
  '....#',
  '....#',
  '....#',
  '....#',
  '#...#',
  '.###.'
];
const M = [
  '#...#',
  '##.##',
  '#.#.#',
  '#.#.#',
  '#...#',
  '#...#',
  '#...#',
  '#...#',
  '#...#'
];
const GLYPHS = [J, M];
const GW = 5, GH = 7, GAP = 1;

function crc32(buf) {
  let c, table = crc32.table;
  if (!table) {
    table = crc32.table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

function makePng(size) {
  const rowBytes = size * 3 + 1;
  const raw = Buffer.alloc(rowBytes * size);

  // Background color: #1f6f4a
  const bg = [0x1f, 0x6f, 0x4a];
  const fg = [0xff, 0xff, 0xff];

  // Letter layout
  const totalCells = GLYPHS.length * GW + (GLYPHS.length - 1) * GAP; // 11
  const cell = Math.max(1, Math.floor((size * 0.62) / totalCells));
  const textW = totalCells * cell;
  const textH = GH * cell;
  const x0 = Math.round((size - textW) / 2);
  const y0 = Math.round((size - textH) / 2);

  // Build a set of white pixels
  const white = new Uint8Array(size * size);
  GLYPHS.forEach((glyph, gi) => {
    const gx = x0 + gi * (GW + GAP) * cell;
    for (let r = 0; r < GH; r++) {
      for (let c = 0; c < GW; c++) {
        if (glyph[r][c] !== '#') continue;
        const py0 = y0 + r * cell;
        const px0 = gx + c * cell;
        for (let y = py0; y < py0 + cell && y < size; y++) {
          for (let x = px0; x < px0 + cell && x < size; x++) {
            white[y * size + x] = 1;
          }
        }
      }
    }
  });

  // Thin white inner frame (matches icon.svg)
  const inset = Math.round(size * 0.07);
  const frame = Math.max(2, Math.round(size * 0.012));
  for (let y = 0; y < size; y++) {
    const rowStart = y * rowBytes + 1;
    for (let x = 0; x < size; x++) {
      let rgb = bg;
      const onFrame = (x >= inset && x < inset + frame && y >= inset && y < size - inset) ||
                      (x >= size - inset - frame && x < size - inset && y >= inset && y < size - inset) ||
                      (y >= inset && y < inset + frame && x >= inset && x < size - inset) ||
                      (y >= size - inset - frame && y < size - inset && x >= inset && x < size - inset);
      if (onFrame) {
        rgb = [0x6f, 0xa8, 0x8c];
      }
      if (white[y * size + x]) rgb = fg;
      const o = rowStart + x * 3;
      raw[o] = rgb[0];
      raw[o + 1] = rgb[1];
      raw[o + 2] = rgb[2];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 2;  // color type: RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const outDir = path.resolve(__dirname, '..');
[192, 512].forEach((size) => {
  fs.writeFileSync(path.join(outDir, `icon-${size}.png`), makePng(size));
  console.log(`wrote icon-${size}.png`);
});
