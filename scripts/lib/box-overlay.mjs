// 纯 Node（内置 zlib，零第三方依赖）的 PNG 画框工具：
// 1. 修图画框：在基准图上描不透明实色空心框（框内部原图像素不动），供 edit 模型当定位参考；
// 2. 版面框对照图：把页面 items 的 bbox 和 id 画在生成图上，供 Agent 读图核对提示词框与实际画面的偏差。

import { inflateSync, deflateSync } from 'node:zlib';

import { EDIT } from '../../config/manga.mjs';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

export const BOX_COLOR_CYCLE = ['red', 'blue', 'green', 'purple', 'orange', 'yellow', 'black'];

const TYPE_COLORS = { panel: 'blue', character: 'red', bubble: 'green' };
const TYPE_COLOR_FALLBACK = { panel: '#2563eb', character: '#e11d48', bubble: '#16a34a', other: '#eab308' };

// ---------------------------------------------------------------- PNG 编解码

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  typeBuf.copy(out, 4);
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 8 + data.length);
  return out;
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** 解码 8-bit 非隔行 PNG → { width, height, data: RGBA Uint8Array }；非 PNG 直接报可读错误 */
export function decodePng(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('底图不是 PNG 图片（CLI 画框暂只支持 PNG；如果当前版本是手动上传的 JPG/WebP，请先在网页切换 PNG 版本）');
  }
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let plte = null;
  let trns = null;
  const idat = [];

  let off = 8;
  while (off + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(off);
    const type = buffer.toString('ascii', off + 4, off + 8);
    const start = off + 8;
    const end = start + length;
    if (end + 4 > buffer.length) throw new Error('PNG 数据不完整（文件可能被截断）');
    if (type === 'IHDR') {
      width = buffer.readUInt32BE(start);
      height = buffer.readUInt32BE(start + 4);
      bitDepth = buffer[start + 8];
      colorType = buffer[start + 9];
      interlace = buffer[start + 12];
    } else if (type === 'PLTE') {
      plte = buffer.subarray(start, end);
    } else if (type === 'tRNS') {
      trns = buffer.subarray(start, end);
    } else if (type === 'IDAT') {
      idat.push(buffer.subarray(start, end));
    } else if (type === 'IEND') {
      break;
    }
    off = end + 4;
  }

  if (!width || !height) throw new Error('PNG 缺少有效的 IHDR 头');
  const channels = CHANNELS[colorType];
  if (!channels || bitDepth !== 8 || interlace !== 0) {
    throw new Error(`暂不支持的 PNG 编码格式（bitDepth=${bitDepth}, colorType=${colorType}, interlace=${interlace}）`);
  }

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length < height * (stride + 1)) throw new Error('PNG 像素数据长度不足');

  let prevRow = new Uint8Array(stride);
  let curRow = new Uint8Array(stride);
  const rgba = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    const src = rowStart + 1;
    for (let x = 0; x < stride; x += 1) {
      const val = raw[src + x];
      const a = x >= channels ? curRow[x - channels] : 0;
      const b = prevRow[x];
      const c = x >= channels ? prevRow[x - channels] : 0;
      let out = val;
      if (filter === 1) out = val + a;
      else if (filter === 2) out = val + b;
      else if (filter === 3) out = val + Math.floor((a + b) / 2);
      else if (filter === 4) out = val + paeth(a, b, c);
      else if (filter !== 0) throw new Error(`PNG 出现未知滤波器类型：${filter}`);
      curRow[x] = out & 0xff;
    }

    const dstRow = y * width * 4;
    for (let px = 0; px < width; px += 1) {
      const s = px * channels;
      const d = dstRow + px * 4;
      if (colorType === 0) {
        const v = curRow[s];
        rgba[d] = v;
        rgba[d + 1] = v;
        rgba[d + 2] = v;
        rgba[d + 3] = 255;
      } else if (colorType === 2) {
        rgba[d] = curRow[s];
        rgba[d + 1] = curRow[s + 1];
        rgba[d + 2] = curRow[s + 2];
        rgba[d + 3] = 255;
      } else if (colorType === 3) {
        const idx = curRow[s];
        rgba[d] = plte ? plte[idx * 3] || 0 : 0;
        rgba[d + 1] = plte ? plte[idx * 3 + 1] || 0 : 0;
        rgba[d + 2] = plte ? plte[idx * 3 + 2] || 0 : 0;
        rgba[d + 3] = trns && idx < trns.length ? trns[idx] : 255;
      } else if (colorType === 4) {
        const v = curRow[s];
        rgba[d] = v;
        rgba[d + 1] = v;
        rgba[d + 2] = v;
        rgba[d + 3] = curRow[s + 1];
      } else {
        rgba[d] = curRow[s];
        rgba[d + 1] = curRow[s + 1];
        rgba[d + 2] = curRow[s + 2];
        rgba[d + 3] = curRow[s + 3];
      }
    }
    const tmp = prevRow;
    prevRow = curRow;
    curRow = tmp;
  }

  return { width, height, data: rgba };
}

/** 把 RGBA 像素编码成标准 8-bit RGB PNG */
export function encodePng(width, height, rgba) {
  const stride = width * 3;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    const srcRow = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      const s = srcRow + x * 4;
      const d = rowStart + 1 + x * 3;
      raw[d] = rgba[s];
      raw[d + 1] = rgba[s + 1];
      raw[d + 2] = rgba[s + 2];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolor RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------- 颜色

function hexToRgb(hex) {
  const clean = String(hex || '').replace(/^#/, '').trim();
  if (clean.length === 3) {
    return [parseInt(clean[0] + clean[0], 16), parseInt(clean[1] + clean[1], 16), parseInt(clean[2] + clean[2], 16)];
  }
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function normalizeHex(raw) {
  const m = String(raw || '').trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  let h = m[1].toLowerCase();
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  return `#${h}`;
}

export function nearestSwatch(rgb, swatches = EDIT.swatches) {
  let best = swatches[0];
  let bestDist = Infinity;
  for (const sw of swatches) {
    const s = hexToRgb(sw.hex);
    const dist = (rgb[0] - s[0]) ** 2 + (rgb[1] - s[1]) ** 2 + (rgb[2] - s[2]) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = sw;
    }
  }
  return best;
}

/** 把 --box / --rect 的颜色参数解析成统一结构（支持 swatch value、中文名、#RRGGBB） */
export function resolveColorSpec(raw, swatches = EDIT.swatches) {
  if (raw === undefined || raw === null) return null;
  const text = String(raw).trim();
  if (!text) return null;
  const lower = text.toLowerCase();
  const found = swatches.find(
    (item) => item.value.toLowerCase() === lower || item.label === text || `${item.label}色` === text
  );
  if (found) {
    return { value: found.value, hex: found.hex, rgb: hexToRgb(found.hex), promptLabel: found.label };
  }
  const hex = normalizeHex(text);
  if (hex) {
    const rgb = hexToRgb(hex);
    const near = nearestSwatch(rgb, swatches);
    return { value: hex, hex, rgb, promptLabel: near.label };
  }
  return null;
}

export function swatchPromptLabel(mark, swatches = EDIT.swatches) {
  const sw = swatches.find((item) => item.value === mark.color) || nearestSwatch(hexToRgb(mark.hex || mark.color), swatches);
  return sw?.label || '彩色';
}

// ---------------------------------------------------------------- 参数解析成 marks

function validBbox(bbox) {
  return (
    Array.isArray(bbox) &&
    bbox.length === 4 &&
    bbox.every((v) => Number.isFinite(Number(v))) &&
    Number(bbox[0]) < Number(bbox[2]) &&
    Number(bbox[1]) < Number(bbox[3])
  );
}

/**
 * 把 --box <id>[:color]、--rect x1,y1,x2,y2[:color] 解析成几何 marks。
 * 坐标与 page.json 的 bbox 一致（page.size 坐标系，左上原点）；未指定颜色时自动分配未用过的颜色。
 */
export function resolveBoxMarks({ page, boxArgs = [], rectArgs = [], swatches = EDIT.swatches }) {
  const warnings = [];
  const marks = [];
  const usedColors = new Set();
  const usedIds = new Set();
  const pageW = Number(page.size?.[0]) || 896;
  const pageH = Number(page.size?.[1]) || 1152;

  const listOf = (v, name, example) => {
    if (v === undefined) return { list: [] };
    const arr = Array.isArray(v) ? v : [v];
    for (const entry of arr) {
      if (typeof entry !== 'string' || !entry.trim()) {
        return { error: `${name} 后面要跟参数，例如 ${name} ${example}` };
      }
    }
    return { list: arr };
  };

  const boxes = listOf(boxArgs, '--box', 'bb_01:red');
  if (boxes.error) return { ok: false, error: boxes.error };
  const rects = listOf(rectArgs, '--rect', '120,300,260,460:blue');
  if (rects.error) return { ok: false, error: rects.error };

  const pickColor = (raw, label) => {
    if (raw !== undefined && raw !== '') {
      const c = resolveColorSpec(raw, swatches);
      if (!c) {
        return {
          error: `${label} 的颜色「${raw}」不合法。可用：${swatches.map((s) => s.value).join(' / ')}、中文色名（如 红 / 蓝色）或 #RRGGBB`,
        };
      }
      usedColors.add(c.value);
      return { color: c };
    }
    const nextValue = BOX_COLOR_CYCLE.find((v) => !usedColors.has(v)) || BOX_COLOR_CYCLE[marks.length % BOX_COLOR_CYCLE.length];
    const c = resolveColorSpec(nextValue, swatches);
    usedColors.add(c.value);
    return { color: c };
  };

  for (const rawEntry of boxes.list) {
    const text = rawEntry.trim();
    const colon = text.lastIndexOf(':');
    const idPart = (colon >= 0 ? text.slice(0, colon) : text).trim();
    const colorPart = colon >= 0 ? text.slice(colon + 1).trim() : undefined;
    if (!idPart) return { ok: false, error: `--box 缺少 item id：${rawEntry}` };
    const item = (page.items || []).find((it) => String(it.id) === idPart);
    if (!item) {
      const ids = (page.items || []).map((it) => it.id).filter(Boolean).slice(0, 40).join('、');
      return { ok: false, error: `本页找不到 id 为「${idPart}」的框。现有 item id：${ids || '（无）'}（可用 page show --page ${page.index} 查看）` };
    }
    if (!validBbox(item.bbox)) {
      return { ok: false, error: `item「${idPart}」的 bbox 不合法：${JSON.stringify(item.bbox)}` };
    }
    const picked = pickColor(colorPart, `--box ${idPart}`);
    if (picked.error) return { ok: false, error: picked.error };
    const c = picked.color;
    marks.push({
      id: item.id,
      refId: item.id,
      tool: 'rect',
      color: c.value,
      hex: c.hex,
      bbox: item.bbox.map((v) => Math.round(Number(v))),
      promptColor: c.promptLabel,
    });
    usedIds.add(String(item.id));
  }

  for (const rawEntry of rects.list) {
    const text = rawEntry.trim();
    const colon = text.lastIndexOf(':');
    const coordsPart = (colon >= 0 ? text.slice(0, colon) : text).trim();
    const colorPart = colon >= 0 ? text.slice(colon + 1).trim() : undefined;
    const nums = coordsPart.split(',').map((s) => Number(s.trim()));
    if (nums.length !== 4 || nums.some((n) => !Number.isFinite(n)) || !(nums[0] < nums[2]) || !(nums[1] < nums[3])) {
      return { ok: false, error: `--rect 要写 x1,y1,x2,y2 且满足 x1<x2、y1<y2，例如 120,300,260,460:red（收到：${rawEntry}）` };
    }
    const nx1 = Math.max(0, Math.min(pageW, Math.round(nums[0])));
    const ny1 = Math.max(0, Math.min(pageH, Math.round(nums[1])));
    const nx2 = Math.max(0, Math.min(pageW, Math.round(nums[2])));
    const ny2 = Math.max(0, Math.min(pageH, Math.round(nums[3])));
    if (nx1 >= nx2 || ny1 >= ny2) {
      return { ok: false, error: `--rect 矩形 [${coordsPart}] 完全在页面画布 ${pageW}×${pageH} 之外` };
    }
    if (nx1 !== Math.round(nums[0]) || ny1 !== Math.round(nums[1]) || nx2 !== Math.round(nums[2]) || ny2 !== Math.round(nums[3])) {
      warnings.push(`自定义框 [${coordsPart}] 超出画布边缘，已裁到 [${nx1},${ny1},${nx2},${ny2}]`);
    }
    const picked = pickColor(colorPart, `--rect ${coordsPart}`);
    if (picked.error) return { ok: false, error: picked.error };
    const c = picked.color;
    let n = marks.filter((m) => !m.refId).length + 1;
    while (usedIds.has(`r${n}`)) n += 1;
    usedIds.add(`r${n}`);
    marks.push({
      id: `r${n}`,
      tool: 'rect',
      color: c.value,
      hex: c.hex,
      bbox: [nx1, ny1, nx2, ny2],
      promptColor: c.promptLabel,
    });
  }

  return { ok: true, marks, warnings };
}

// ---------------------------------------------------------------- 像素绘制

function fillRect(data, W, H, x, y, w, h, rgb) {
  const x0 = Math.max(0, Math.min(W, Math.round(x)));
  const y0 = Math.max(0, Math.min(H, Math.round(y)));
  const x1 = Math.max(0, Math.min(W, Math.round(x + w)));
  const y1 = Math.max(0, Math.min(H, Math.round(y + h)));
  for (let yy = y0; yy < y1; yy += 1) {
    for (let xx = x0; xx < x1; xx += 1) {
      const p = (yy * W + xx) * 4;
      data[p] = rgb[0];
      data[p + 1] = rgb[1];
      data[p + 2] = rgb[2];
      data[p + 3] = 255;
    }
  }
}

function strokeRect(data, W, H, x1, y1, x2, y2, lw, rgb) {
  const bx1 = Math.round(Math.min(x1, x2));
  const by1 = Math.round(Math.min(y1, y2));
  const bx2 = Math.round(Math.max(x1, x2));
  const by2 = Math.round(Math.max(y1, y2));
  const t = Math.max(2, Math.round(lw));
  const w = Math.max(1, bx2 - bx1);
  const h = Math.max(1, by2 - by1);
  fillRect(data, W, H, bx1, by1, w, t, rgb); // 上
  fillRect(data, W, H, bx1, Math.max(by1, by2 - t), w, t, rgb); // 下
  fillRect(data, W, H, bx1, by1, t, h, rgb); // 左
  fillRect(data, W, H, Math.max(bx1, bx2 - t), by1, t, h, rgb); // 右
}

const FONT_5X7 = {
  ' ': '...../...../...../...../...../...../.....',
  A: '.###./#...#/#...#/#####/#...#/#...#/#...#',
  B: '####./#...#/#...#/####./#...#/#...#/####.',
  C: '.###./#...#/#..../#..../#..../#...#/.###.',
  D: '####./#...#/#...#/#...#/#...#/#...#/####.',
  E: '#####/#..../#..../####./#..../#..../#####',
  F: '#####/#..../#..../####./#..../#..../#....',
  G: '.###./#...#/#..../#.###/#...#/#...#/.####',
  H: '#...#/#...#/#...#/#####/#...#/#...#/#...#',
  I: '.###./..#../..#../..#../..#../..#../.###.',
  J: '..###/...#./...#./...#./#..#./#..#./.##..',
  K: '#...#/#..#./#.#../##.../#.#../#..#./#...#',
  L: '#..../#..../#..../#..../#..../#..../#####',
  M: '#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#',
  N: '#...#/#...#/##..#/#.#.#/#..##/#...#/#...#',
  O: '.###./#...#/#...#/#...#/#...#/#...#/.###.',
  P: '####./#...#/#...#/####./#..../#..../#....',
  Q: '.###./#...#/#...#/#...#/#.#.#/#..#./.##.#',
  R: '####./#...#/#...#/####./#.#../#..#./#...#',
  S: '.####/#..../#..../.###./....#/....#/####.',
  T: '#####/..#../..#../..#../..#../..#../..#..',
  U: '#...#/#...#/#...#/#...#/#...#/#...#/.###.',
  V: '#...#/#...#/#...#/#...#/#...#/.#.#./..#..',
  W: '#...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#',
  X: '#...#/#...#/.#.#./..#../.#.#./#...#/#...#',
  Y: '#...#/#...#/.#.#./..#../..#../..#../..#..',
  Z: '#####/....#/...#./..#../.#.../#..../#####',
  '0': '.###./#...#/#..##/#.#.#/##..#/#...#/.###.',
  '1': '..#../.##../..#../..#../..#../..#../.###.',
  '2': '.###./#...#/....#/...#./..#../.#.../#####',
  '3': '#####/...#./..#../...#./....#/#...#/.###.',
  '4': '...#./..##./.#.#./#..#./#####/...#./...#.',
  '5': '#####/#..../####./....#/....#/#...#/.###.',
  '6': '..##./.#.../#..../####./#...#/#...#/.###.',
  '7': '#####/....#/...#./..#../.#.../.#.../.#...',
  '8': '.###./#...#/#...#/.###./#...#/#...#/.###.',
  '9': '.###./#...#/#...#/.####/....#/...#./.##..',
  a: '...../...../.###./....#/.####/#...#/.####',
  b: '#..../#..../#.##./##..#/#...#/#...#/####.',
  c: '...../...../.###./#..../#..../#...#/.###.',
  d: '....#/....#/.##.#/#..##/#...#/#...#/.####',
  e: '...../...../.###./#...#/#####/#..../.###.',
  f: '..##./.#..#/.#.../####./.#.../.#.../.#...',
  g: '...../.####/#...#/#...#/.####/....#/.###.',
  h: '#..../#..../#.##./##..#/#...#/#...#/#...#',
  i: '..#../...../.##../..#../..#../..#../.###.',
  j: '...#./...../..##./...#./...#./#..#./.##..',
  k: '#..../#..../#..#./#.#../##.../#.#../#..#.',
  l: '.##../..#../..#../..#../..#../..#../.###.',
  m: '...../...../##.#./#.#.#/#.#.#/#...#/#...#',
  n: '...../...../#.##./##..#/#...#/#...#/#...#',
  o: '...../...../.###./#...#/#...#/#...#/.###.',
  p: '...../####./#...#/#...#/####./#..../#....',
  q: '...../.####/#...#/#...#/.####/....#/....#',
  r: '...../...../#.##./##..#/#..../#..../#....',
  s: '...../...../.####/#..../.###./....#/####.',
  t: '.#.../.#.../####./.#.../.#.../.#..#/..##.',
  u: '...../...../#...#/#...#/#...#/#..##/.##.#',
  v: '...../...../#...#/#...#/#...#/.#.#./..#..',
  w: '...../...../#...#/#...#/#.#.#/#.#.#/.#.#.',
  x: '...../...../#...#/.#.#./..#../.#.#./#...#',
  y: '...../#...#/#...#/#...#/.####/....#/.###.',
  z: '...../...../#####/...#./..#../.#.../#####',
  _: '...../...../...../...../...../...../#####',
  '-': '...../...../...../#####/...../...../.....',
  '.': '...../...../...../...../...../.##../.##..',
  ':': '...../.##../.##../...../.##../.##../.....',
  '/': '....#/....#/...#./..#../.#.../#..../#....',
  '#': '.#.#./.#.#./#####/.#.#./#####/.#.#./.#.#.',
  '(': '...#./..#../.#.../.#.../.#.../..#../...#.',
  ')': '.#.../..#../...#./...#./...#./..#../.#...',
  '[': '.###./.#.../.#.../.#.../.#.../.#.../.###.',
  ']': '.###./...#./...#./...#./...#./...#./.###.',
  '?': '.###./#...#/....#/...#./..#../...../..#..',
};

const GLYPHS = Object.fromEntries(Object.entries(FONT_5X7).map(([k, v]) => [k, v.split('/')]));

function textWidth(text, scale) {
  return text.length * 6 * scale + 2 * scale;
}

function drawTextTag(data, W, H, x, y, text, bgRgb, scale) {
  const tagW = textWidth(text, scale);
  const tagH = 9 * scale;
  const tx = Math.max(0, Math.min(W - tagW, Math.round(x)));
  const ty = Math.max(0, Math.min(H - tagH, Math.round(y)));
  fillRect(data, W, H, tx, ty, tagW, tagH, bgRgb);

  const lum = 0.299 * bgRgb[0] + 0.587 * bgRgb[1] + 0.715 * bgRgb[2];
  const fg = lum > 150 ? [17, 24, 39] : [255, 255, 255];
  const startX = tx + 2 * scale;
  const startY = ty + scale;
  for (let i = 0; i < text.length; i += 1) {
    const glyph = GLYPHS[text[i]] || GLYPHS['?'];
    for (let row = 0; row < 7; row += 1) {
      for (let col = 0; col < 5; col += 1) {
        if (glyph[row][col] === '#') {
          fillRect(data, W, H, startX + (i * 6 + col) * scale, startY + row * scale, scale, scale, fg);
        }
      }
    }
  }
  return { x0: tx, y0: ty, x1: tx + tagW, y1: ty + tagH };
}

function overlaps(a, b) {
  return a.x0 < b.x1 - 2 && a.x1 > b.x0 + 2 && a.y0 < b.y1 - 2 && a.y1 > b.y0 + 2;
}

// ---------------------------------------------------------------- 对外两种图

/**
 * 修图输入底图：只画纯色实线空心框，框内原图不动、不写标签文字。
 */
export function drawEditBoxesOverlay({ imageBytes, pageSize, marks }) {
  const decoded = decodePng(imageBytes);
  const { width, height } = decoded;
  const sx = width / (Number(pageSize?.[0]) || width);
  const sy = height / (Number(pageSize?.[1]) || height);
  const lw = Math.max(3, Math.round(width / 300));
  for (const mark of marks || []) {
    if (!validBbox(mark.bbox)) continue;
    const [x1, y1, x2, y2] = mark.bbox;
    strokeRect(decoded.data, width, height, x1 * sx, y1 * sy, x2 * sx, y2 * sy, lw, hexToRgb(mark.hex));
  }
  return { png: encodePng(width, height, decoded.data), width, height };
}

/**
 * 版面框对照图：所有 item 按类型上色画空心框 + 框角实底 id 标签，用来给 Agent 读图核对位置。
 */
export function drawPageBoxesOverlay({ imageBytes, pageSize, items, swatches = EDIT.swatches }) {
  const decoded = decodePng(imageBytes);
  const { width, height } = decoded;
  const sx = width / (Number(pageSize?.[0]) || width);
  const sy = height / (Number(pageSize?.[1]) || height);
  const lw = Math.max(3, Math.round(width / 300));
  const scale = Math.max(2, Math.round(width / 448));
  const placed = [];
  let count = 0;

  for (const item of items || []) {
    if (!validBbox(item?.bbox)) continue;
    const colorKey = TYPE_COLORS[item.type] || 'other';
    const swatch = swatches.find((s) => s.value === colorKey);
    const rgb = swatch ? hexToRgb(swatch.hex) : hexToRgb(TYPE_COLOR_FALLBACK[colorKey] || TYPE_COLOR_FALLBACK.other);
    const [x1, y1, x2, y2] = item.bbox;
    const bx1 = x1 * sx;
    const by1 = y1 * sy;
    const bx2 = x2 * sx;
    const by2 = y2 * sy;
    strokeRect(decoded.data, width, height, bx1, by1, bx2, by2, lw, rgb);

    const label = String(item.id || item.type || 'item');
    const tagW = textWidth(label, scale);
    const tagH = 9 * scale;
    const candidates = [];
    for (const shift of [0, Math.round(tagW / 2), tagW, tagW * 2]) {
      candidates.push([bx1 + shift, by1 - tagH]);
    }
    for (const shift of [0, Math.round(tagW / 2), tagW]) {
      candidates.push([bx1 + shift, by1]);
      candidates.push([bx1 + shift, by1 + tagH + 2]);
    }
    let chosenRect = null;
    for (const [cx, cy] of candidates) {
      const x0 = Math.max(0, Math.min(width - tagW, Math.round(cx)));
      const y0 = Math.max(0, Math.min(height - tagH, Math.round(cy)));
      const rect = { x0, y0, x1: x0 + tagW, y1: y0 + tagH };
      if (!placed.some((p) => overlaps(p, rect))) {
        chosenRect = rect;
        break;
      }
    }
    if (!chosenRect) {
      const [cx, cy] = candidates[0];
      const x0 = Math.max(0, Math.min(width - tagW, Math.round(cx)));
      const y0 = Math.max(0, Math.min(height - tagH, Math.round(cy)));
      chosenRect = { x0, y0, x1: x0 + tagW, y1: y0 + tagH };
    }
    drawTextTag(decoded.data, width, height, chosenRect.x0, chosenRect.y0, label, rgb, scale);
    placed.push(chosenRect);
    count += 1;
  }

  return { png: encodePng(width, height, decoded.data), width, height, count };
}
