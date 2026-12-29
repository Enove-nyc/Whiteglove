import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ext = join(root, "extension");
const sizes = [16, 32, 48, 128];

for (const size of sizes) {
  const png = await sharp(join(root, "public/icon-512.png"))
    .resize(size, size, { fit: "fill" })
    .png()
    .toBuffer();
  await mkdir(join(ext, "icons"), { recursive: true });
  await writeFile(join(ext, "icons", `icon${size}.png`), png);
}

const files = [
  "manifest.json",
  "popup.html",
  "popup.js",
  ...sizes.map((size) => `icons/icon${size}.png`),
];

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function dosTime() {
  // Fixed timestamp so the zip is reproducible: 2026-12-28 21:47:00.
  const time = (21 << 11) | (47 << 5);
  const date = ((2026 - 1980) << 9) | (12 << 5) | 28;
  return { time, date };
}

const locals = [];
const centrals = [];
let offset = 0;
const stamp = dosTime();
for (const name of files) {
  const data = await readFile(join(ext, name));
  const compressed = deflateRawSync(data, { level: 9 });
  const nameBuf = Buffer.from(name);
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0, 6);
  local.writeUInt16LE(8, 8);
  local.writeUInt16LE(stamp.time, 10);
  local.writeUInt16LE(stamp.date, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  local.writeUInt16LE(0, 28);
  const localFull = Buffer.concat([local, nameBuf, compressed]);
  locals.push(localFull);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0, 8);
  central.writeUInt16LE(8, 10);
  central.writeUInt16LE(stamp.time, 12);
  central.writeUInt16LE(stamp.date, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt32LE(offset, 42);
  centrals.push(Buffer.concat([central, nameBuf]));
  offset += localFull.length;
}

const centralBuf = Buffer.concat(centrals);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(centralBuf.length, 12);
end.writeUInt32LE(offset, 16);

const manifest = JSON.parse(await readFile(join(ext, "manifest.json"), "utf8"));
const zipName = `white-glove-itineraries-${manifest.version}.zip`;
await mkdir(join(ext, "dist-zip"), { recursive: true });
await writeFile(join(ext, "dist-zip", zipName), Buffer.concat([...locals, centralBuf, end]));
console.log(`Wrote extension/icons and extension/dist-zip/${zipName}`);
