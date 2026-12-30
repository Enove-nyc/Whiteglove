/** Small byte-mode QR encoder (ECC M), versions 1-6. Draws an SVG. */

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
function mul(a: number, b: number) {
  if (!a || !b) return 0;
  return EXP[LOG[a] + LOG[b]];
}
function rsGenerator(degree: number) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= mul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly;
}
function rsEncode(data: number[], degree: number) {
  const gen = rsGenerator(degree);
  const res = new Array(degree).fill(0);
  for (const b of data) {
    const factor = b ^ res[0];
    res.shift();
    res.push(0);
    for (let i = 0; i < degree; i++) res[i] ^= mul(gen[i + 1], factor);
  }
  return res;
}

// version: [total codewords, ec codewords per block, blocks]
const VERSIONS: Record<number, [number, number, number]> = {
  1: [26, 10, 1],
  2: [44, 16, 1],
  3: [70, 26, 1],
  4: [100, 18, 2],
  5: [134, 24, 2],
  6: [172, 16, 4],
};

function dataCapacity(version: number) {
  const [total, ec, blocks] = VERSIONS[version];
  return total - ec * blocks;
}

function bitsToBytes(bits: number[]) {
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | (bits[i + j] ?? 0);
    out.push(b);
  }
  return out;
}

function encodeData(text: string) {
  const bytes = Array.from(new TextEncoder().encode(text));
  let version = 1;
  while (version <= 6 && dataCapacity(version) < 2 + bytes.length + (version >= 10 ? 0 : 0)) version++;
  // count bits: 8 for versions 1-9
  const needed = 4 + 8 + bytes.length * 8;
  version = 1;
  while (version <= 6 && dataCapacity(version) * 8 < needed) version++;
  if (version > 6) return null;
  const bits: number[] = [];
  const push = (value: number, len: number) => { for (let i = len - 1; i >= 0; i--) bits.push((value >> i) & 1); };
  push(0b0100, 4);
  push(bytes.length, 8);
  for (const b of bytes) push(b, 8);
  const cap = dataCapacity(version) * 8;
  for (let i = 0; i < 4 && bits.length < cap; i++) bits.push(0);
  while (bits.length % 8) bits.push(0);
  const data = bitsToBytes(bits);
  const pads = [0xec, 0x11];
  let p = 0;
  while (data.length < dataCapacity(version)) data.push(pads[p++ % 2]);
  return { version, data };
}

function interleave(version: number, data: number[]) {
  const [, ecLen, blocks] = VERSIONS[version];
  const shortLen = Math.floor(data.length / blocks);
  const longCount = data.length % blocks;
  const groups: number[][] = [];
  const ecs: number[][] = [];
  let at = 0;
  for (let i = 0; i < blocks; i++) {
    const len = shortLen + (i >= blocks - longCount ? 1 : 0);
    const block = data.slice(at, at + len);
    at += len;
    groups.push(block);
    ecs.push(rsEncode(block, ecLen));
  }
  const out: number[] = [];
  const max = Math.max(...groups.map((g) => g.length));
  for (let i = 0; i < max; i++) for (const g of groups) if (i < g.length) out.push(g[i]);
  for (let i = 0; i < ecLen; i++) for (const e of ecs) out.push(e[i]);
  return out;
}

function sizeOf(version: number) { return 21 + (version - 1) * 4; }

function placeFinders(mod: (boolean | null)[][], reserved: boolean[][]) {
  const n = mod.length;
  const draw = (r: number, c: number) => {
    for (let y = -1; y <= 7; y++) for (let x = -1; x <= 7; x++) {
      const rr = r + y, cc = c + x;
      if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
      const on = x >= 0 && x <= 6 && y >= 0 && y <= 6 && (x === 0 || x === 6 || y === 0 || y === 6 || (x >= 2 && x <= 4 && y >= 2 && y <= 4));
      mod[rr][cc] = on;
      reserved[rr][cc] = true;
    }
  };
  draw(0, 0); draw(0, n - 7); draw(n - 7, 0);
}

function placeAlign(mod: (boolean | null)[][], reserved: boolean[][], version: number) {
  if (version < 2) return;
  const n = mod.length;
  const pos = version === 2 ? 18 : version === 3 ? 22 : version === 4 ? 26 : version === 5 ? 30 : 34;
  const centers = [6, pos];
  for (const r of centers) for (const c of centers) {
    if (reserved[r][c] && !((r === 6 && c === pos) || (r === pos && c === 6) || (r === pos && c === pos))) continue;
    if ((r < 9 && c < 9) || (r < 9 && c > n - 9) || (r > n - 9 && c < 9)) continue;
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
      const on = Math.max(Math.abs(x), Math.abs(y)) !== 1;
      mod[r + y][c + x] = on;
      reserved[r + y][c + x] = true;
    }
  }
}

function reserveFormat(reserved: boolean[][]) {
  const n = reserved.length;
  for (let i = 0; i < 9; i++) { reserved[8][i] = true; reserved[i][8] = true; }
  for (let i = 0; i < 8; i++) { reserved[8][n - 1 - i] = true; reserved[n - 1 - i][8] = true; }
  reserved[n - 8][8] = true;
}

function maskBit(mask: number, r: number, c: number) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function formatBits(mask: number) {
  // ECC M = 00
  let data = mask;
  let bits = data << 10;
  const gen = 0b10100110111;
  for (let i = 14; i >= 10; i--) if ((bits >> i) & 1) bits ^= gen << (i - 10);
  return ((data << 10) | bits) ^ 0b101010000010010;
}

function drawFormat(mod: (boolean | null)[][], mask: number) {
  const n = mod.length;
  const bits = formatBits(mask);
  const bit = (i: number) => ((bits >> (14 - i)) & 1) === 1;
  for (let i = 0; i <= 5; i++) mod[8][i] = bit(i);
  mod[8][7] = bit(6);
  mod[8][8] = bit(7);
  mod[7][8] = bit(8);
  for (let i = 9; i <= 14; i++) mod[14 - i][8] = bit(i);
  for (let i = 0; i <= 7; i++) mod[n - 1 - i][8] = bit(i);
  for (let i = 8; i <= 14; i++) mod[8][n - 15 + i] = bit(i);
  mod[n - 8][8] = true;
}

function placeData(mod: (boolean | null)[][], reserved: boolean[][], data: number[], mask: number) {
  const n = mod.length;
  const bits: number[] = [];
  for (const b of data) for (let i = 7; i >= 0; i--) bits.push((b >> i) & 1);
  let k = 0;
  let upward = true;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < n; i++) {
      const row = upward ? n - 1 - i : i;
      for (const c of [col, col - 1]) {
        if (reserved[row][c]) continue;
        const bit = k < bits.length ? bits[k++] : 0;
        const masked = maskBit(mask, row, c) ? bit ^ 1 : bit;
        mod[row][c] = masked === 1;
      }
    }
    upward = !upward;
  }
}


function penalty(mod: (boolean | null)[][]) {
  const n = mod.length;
  const dark = (r: number, c: number) => mod[r][c] === true;
  let score = 0;
  const runScore = (line: boolean[]) => {
    let run = 1;
    let add = 0;
    for (let i = 1; i < line.length; i++) {
      if (line[i] === line[i - 1]) run++;
      else {
        if (run >= 5) add += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) add += 3 + (run - 5);
    return add;
  };
  for (let r = 0; r < n; r++) score += runScore(Array.from({ length: n }, (_, c) => dark(r, c)));
  for (let c = 0; c < n; c++) score += runScore(Array.from({ length: n }, (_, r) => dark(r, c)));
  for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) {
    const v = dark(r, c);
    if (v === dark(r, c + 1) && v === dark(r + 1, c) && v === dark(r + 1, c + 1)) score += 3;
  }
  const pattern = [true, false, true, true, true, false, true];
  const hasPattern = (line: boolean[], at: number) => pattern.every((v, i) => line[at + i] === v);
  const finderLike = (line: boolean[]) => {
    let add = 0;
    for (let i = 0; i <= line.length - 7; i++) {
      if (!hasPattern(line, i)) continue;
      const before = i >= 4 && line.slice(i - 4, i).every((v) => !v);
      const after = i + 11 <= line.length && line.slice(i + 7, i + 11).every((v) => !v);
      if (before || after) add += 40;
    }
    return add;
  };
  for (let r = 0; r < n; r++) score += finderLike(Array.from({ length: n }, (_, c) => dark(r, c)));
  for (let c = 0; c < n; c++) score += finderLike(Array.from({ length: n }, (_, r) => dark(r, c)));
  let blacks = 0;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (dark(r, c)) blacks++;
  const percent = (blacks * 100) / (n * n);
  score += Math.floor(Math.abs(percent - 50) / 5) * 10;
  return score;
}

export function qrSvg(text: string): string | null {
  const encoded = encodeData(text);
  if (!encoded) return null;
  const data = interleave(encoded.version, encoded.data);
  const n = sizeOf(encoded.version);
  const base: (boolean | null)[][] = Array.from({ length: n }, () => Array<boolean | null>(n).fill(null));
  const reserved = Array.from({ length: n }, () => Array<boolean>(n).fill(false));
  placeFinders(base, reserved);
  for (let i = 8; i < n - 8; i++) {
    base[6][i] = i % 2 === 0;
    base[i][6] = i % 2 === 0;
    reserved[6][i] = true;
    reserved[i][6] = true;
  }
  placeAlign(base, reserved, encoded.version);
  reserveFormat(reserved);
  let mod = base.map((row) => row.slice());
  let best = Number.POSITIVE_INFINITY;
  for (let candidate = 0; candidate < 8; candidate++) {
    const trial = base.map((row) => row.slice());
    placeData(trial, reserved, data, candidate);
    drawFormat(trial, candidate);
    const score = penalty(trial);
    if (score < best) {
      best = score;
      mod = trial;
    }
  }
  const quiet = 4;
  const dim = n + quiet * 2;
  let path = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (mod[r][c]) path += `M${c + quiet} ${r + quiet}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="#fff"/><path d="${path}" fill="#2E211A"/></svg>`;
}
