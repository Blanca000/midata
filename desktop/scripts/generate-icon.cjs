const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const outputPath = path.resolve(__dirname, '../assets/icon.ico');

// Si ya existe un ícono personalizado, conservarlo
if (fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0) {
  console.log(`Ícono existente conservado: ${outputPath}`);
  process.exit(0);
}

fs.mkdirSync(path.dirname(outputPath), { recursive: true });

// Tabla CRC32 para chunks PNG
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function isInsideRoundedRect(x, y, size, radius) {
  const min = radius;
  const max = size - 1 - radius;
  if (x >= min && x <= max) return true;
  if (y >= min && y <= max) return true;

  const cx = x < min ? min : max;
  const cy = y < min ? min : max;
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

function isBrandGlyphPixel(nx, ny) {
  // Monograma "M" geométrico minimalista en espacio normalizado [0..1]
  const leftBar = nx >= 0.2 && nx <= 0.31 && ny >= 0.24 && ny <= 0.76;
  const rightBar = nx >= 0.69 && nx <= 0.8 && ny >= 0.24 && ny <= 0.76;

  // Diagonales hacia el centro
  const inVertBand = ny >= 0.24 && ny <= 0.62;
  const t = (ny - 0.24) / (0.62 - 0.24);
  const leftDiagCenter = 0.255 + t * (0.5 - 0.255);
  const rightDiagCenter = 0.745 - t * (0.745 - 0.5);
  const halfStroke = 0.058;

  const leftDiag = inVertBand && Math.abs(nx - leftDiagCenter) <= halfStroke;
  const rightDiag = inVertBand && Math.abs(nx - rightDiagCenter) <= halfStroke;

  // Pequeña línea acento financiera debajo
  const accentBar = nx >= 0.35 && nx <= 0.65 && ny >= 0.71 && ny <= 0.76;

  return leftBar || rightBar || leftDiag || rightDiag || accentBar;
}

function buildPngBuffer(size) {
  // Color primario de marca: #184BA1 (R=24, G=75, B=161)
  const bg = [24, 75, 161, 255];
  const fg = [255, 255, 255, 255];
  const border = [11, 51, 117, 255];
  const radius = Math.max(2, Math.round(size * 0.2));

  const raw = Buffer.alloc(size * (size * 4 + 1));
  const samples = size <= 32 ? 2 : 1;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filtro PNG None

    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const px = x + (sx + 0.5) / samples;
          const py = y + (sy + 0.5) / samples;
          const nx = px / size;
          const ny = py / size;

          if (!isInsideRoundedRect(px, py, size, radius)) {
            continue;
          }

          let color = bg;
          if (isBrandGlyphPixel(nx, ny)) {
            color = fg;
          } else if (py >= size * 0.9) {
            color = border;
          }

          r += color[0];
          g += color[1];
          b += color[2];
          a += color[3];
        }
      }

      const denom = samples * samples;
      const offset = rowStart + 1 + x * 4;
      raw[offset] = Math.round(r / denom);
      raw[offset + 1] = Math.round(g / denom);
      raw[offset + 2] = Math.round(b / denom);
      raw[offset + 3] = Math.round(a / denom);
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildIco(sizes) {
  const images = sizes.map((size) => ({
    size,
    data: buildPngBuffer(size),
  }));

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);

  const dirEntries = [];
  let offset = 6 + images.length * 16;

  for (const img of images) {
    const entry = Buffer.alloc(16);
    entry[0] = img.size >= 256 ? 0 : img.size;
    entry[1] = img.size >= 256 ? 0 : img.size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(img.data.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += img.data.length;
  }

  return Buffer.concat([header, ...dirEntries, ...images.map((i) => i.data)]);
}

const icoBuffer = buildIco([16, 32, 48, 256]);
fs.writeFileSync(outputPath, icoBuffer);
console.log(`Ícono generado: ${outputPath} (${icoBuffer.length} bytes)`);
