import fs from "fs";
import path from "path";
import zlib from "zlib";

/**
 * Generates valid, standards-compliant PNG icons (192x192 and 512x512)
 * in corporate Navy Blue (#0A192F) with a Gold (#C5A059) border frame
 * for Android & iOS Progressive Web App installation.
 */

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createGrimsPng(size) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowStride = size * 4 + 1;
  const raw = Buffer.alloc(rowStride * size);

  const borderOuter = Math.floor(size * 0.06);
  const borderInner = Math.floor(size * 0.085);

  for (let y = 0; y < size; y++) {
    const rowStart = y * rowStride;
    raw[rowStart] = 0; // filter type None
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      const isGoldFrame =
        (x >= borderOuter &&
          x <= size - borderOuter &&
          y >= borderOuter &&
          y <= size - borderOuter) &&
        !(
          x >= borderInner &&
          x <= size - borderInner &&
          y >= borderInner &&
          y <= size - borderInner
        );

      if (isGoldFrame) {
        // Subtle Gold Accent (#C5A059)
        raw[px] = 0xc5;
        raw[px + 1] = 0xa0;
        raw[px + 2] = 0x59;
        raw[px + 3] = 255;
      } else {
        // Corporate Navy Blue (#0A192F)
        raw[px] = 0x0a;
        raw[px + 1] = 0x19;
        raw[px + 2] = 0x2f;
        raw[px + 3] = 255;
      }
    }
  }

  const compressed = zlib.deflateSync(raw);

  return Buffer.concat([
    signature,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", compressed),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

const iconsDir = path.join(process.cwd(), "public", "icons");
fs.mkdirSync(iconsDir, { recursive: true });
fs.writeFileSync(path.join(iconsDir, "icon-192x192.png"), createGrimsPng(192));
fs.writeFileSync(path.join(iconsDir, "icon-512x512.png"), createGrimsPng(512));
console.log("Generated PWA icons: icon-192x192.png and icon-512x512.png");
