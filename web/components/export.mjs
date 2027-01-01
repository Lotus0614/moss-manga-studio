// 导出：单张长图 / PDF / ZIP 图片包。
// 全部在浏览器里做，不占服务器算力，也不需要装 canvas。

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`图片加载失败：${src}`));
    img.src = src;
  });
}

/** 收集可导出的页面：每页一张图，按页码排序 */
export function pagesWithImages(items) {
  return (items || [])
    .filter((it) => it?.image)
    .map((it) => ({ image: it.image, index: it.index, title: it.title }))
    .sort((a, b) => (a.index || 0) - (b.index || 0));
}

/**
 * 按页码范围挑页（两端都含）。from / to 是页码，不是数组下标。
 * 范围反了（from > to）就换成升序，缺省端用实际首尾页补。
 */
export function pagesInRange(pages, from, to) {
  const list = (pages || []).filter((it) => it && Number.isFinite(Number(it.index)));
  if (!list.length) return [];
  const indexes = list.map((it) => Number(it.index));
  const low = Number.isFinite(Number(from)) ? Number(from) : Math.min(...indexes);
  const high = Number.isFinite(Number(to)) ? Number(to) : Math.max(...indexes);
  const [start, end] = low <= high ? [low, high] : [high, low];
  return list.filter((it) => Number(it.index) >= start && Number(it.index) <= end);
}

/** 导出压缩档位：无损原图 或 指定质量的 JPEG，PDF / 长图 / ZIP 三种格式通用 */
export const EXPORT_QUALITY_OPTIONS = [
  { value: 'lossless', label: '原图不压缩（保持原图格式，体积最大）' },
  { value: '0.95', label: '高画质 JPEG 95%（轻度压缩）' },
  { value: '0.85', label: '均衡压缩 JPEG 85%（推荐）' },
  { value: '0.7', label: '高压缩 JPEG 70%（体积最小）' },
];

/** 把 quality 档位解析成具体编码参数：'lossless' 不重新编码，其余数字为 JPEG 质量 */
function resolveFormat(quality) {
  if (quality === 'lossless' || quality === 'original') {
    return { lossless: true, mime: 'image/png', ext: '.png', jsPdfFormat: 'PNG', jpegQuality: undefined };
  }
  const q = Number(quality);
  const jpegQuality = Number.isFinite(q) && q > 0 ? Math.min(1, Math.max(0.1, q)) : 0.85;
  return { lossless: false, mime: 'image/jpeg', ext: '.jpg', jsPdfFormat: 'JPEG', jpegQuality };
}

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; // 垫白底，避免原图透明区域转 JPEG 变黑底
  ctx.fillRect(0, 0, width, height);
  return { canvas, ctx };
}

function canvasToBlob(canvas, mime, quality) {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('图片编码失败'))), mime, quality)
  );
}

/** 竖向拼接成一张长图 */
export async function exportLongImage(pages, name = 'chapter', { quality = 0.85 } = {}) {
  const items = pagesWithImages(pages);
  if (!items.length) throw new Error('还没有生成任何图片');
  const fmt = resolveFormat(quality);
  const images = await Promise.all(items.map((it) => loadImage(it.image)));
  // 统一宽度拼接：取出现次数最多的页宽（最常见页尺寸）作基准，其它不同分辨率的页等比缩放到同宽，避免大图突出或两侧露白边
  const widthCounts = new Map();
  for (const img of images) widthCounts.set(img.naturalWidth, (widthCounts.get(img.naturalWidth) || 0) + 1);
  let width = images[0].naturalWidth;
  let bestCount = 0;
  for (const [w, count] of widthCounts) {
    if (count > bestCount || (count === bestCount && w < width)) {
      bestCount = count;
      width = w;
    }
  }
  const scaledHeight = (img) => Math.max(1, Math.round((img.naturalHeight * width) / img.naturalWidth));
  const height = images.reduce((sum, img) => sum + scaledHeight(img), 0);
  const { canvas, ctx } = makeCanvas(width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  let y = 0;
  for (const img of images) {
    const th = scaledHeight(img);
    ctx.drawImage(img, 0, y, width, th);
    y += th;
  }
  if (fmt.lossless) {
    const blob = await canvasToBlob(canvas, 'image/png');
    download(blob, `${name}-long.png`);
  } else {
    const blob = await canvasToBlob(canvas, fmt.mime, fmt.jpegQuality);
    download(blob, `${name}-long${fmt.ext}`);
  }
  return { width, height, pages: images.length };
}

/** 每页一张的 PDF。密码可选；给了就用 PDF 标准安全处理器加密。 */
export async function exportPdf(pages, name = 'chapter', { password = '', quality = 0.85 } = {}) {
  const items = pagesWithImages(pages);
  if (!items.length) throw new Error('还没有生成任何图片');
  const fmt = resolveFormat(quality);
  const jsPDF = await loadJsPdf();
  const images = [];
  for (const it of items) {
    const img = await loadImage(it.image);
    if (fmt.lossless) {
      // 无损档直接取原图原始字节嵌进 PDF（原图是 PNG 就 PNG、是 JPEG 就 JPEG，不膨胀体积）
      const res = await fetch(it.image);
      if (!res.ok) throw new Error(`图片下载失败：${it.image}（${res.status}）`);
      const buffer = await res.arrayBuffer();
      const ext = imageExtension(it.image);
      if (ext === '.png' || ext === '.jpg' || ext === '.jpeg') {
        const isPng = ext === '.png';
        images.push({
          data: `data:${isPng ? 'image/png' : 'image/jpeg'};base64,${arrayBufferToBase64(buffer)}`,
          format: isPng ? 'PNG' : 'JPEG',
          width: img.naturalWidth,
          height: img.naturalHeight,
        });
      } else {
        // webp 等 jsPDF 不认的格式退回 canvas 编码 PNG 兜底
        const { canvas, ctx } = makeCanvas(img.naturalWidth, img.naturalHeight);
        ctx.drawImage(img, 0, 0);
        images.push({ data: canvas.toDataURL('image/png'), format: 'PNG', width: img.naturalWidth, height: img.naturalHeight });
      }
    } else {
      const { canvas, ctx } = makeCanvas(img.naturalWidth, img.naturalHeight);
      ctx.drawImage(img, 0, 0);
      images.push({
        data: canvas.toDataURL(fmt.mime, fmt.jpegQuality),
        format: fmt.jsPdfFormat,
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
    }
  }
  const bytes = buildPdfJs(jsPDF, images, { title: name, password: password.trim() });
  download(new Blob([bytes], { type: 'application/pdf' }), `${name}.pdf`);
  return { pages: images.length, encrypted: Boolean(password.trim()) };
}

/** 每页一张打包成 ZIP：无损档直接打包原图字节；压缩档按所选 JPEG 质量编码为 .jpg。 */
export async function exportZip(pages, name = 'chapter', { quality = 0.85 } = {}) {
  const items = pagesWithImages(pages);
  if (!items.length) throw new Error('还没有生成任何图片');
  const fmt = resolveFormat(quality);
  const files = [];
  for (const it of items) {
    let data;
    let ext;
    if (fmt.lossless) {
      const res = await fetch(it.image);
      if (!res.ok) throw new Error(`图片下载失败：${it.image}（${res.status}）`);
      data = new Uint8Array(await res.arrayBuffer());
      ext = imageExtension(it.image);
    } else {
      const img = await loadImage(it.image);
      const { canvas, ctx } = makeCanvas(img.naturalWidth, img.naturalHeight);
      ctx.drawImage(img, 0, 0);
      const blob = await canvasToBlob(canvas, fmt.mime, fmt.jpegQuality);
      data = new Uint8Array(await blob.arrayBuffer());
      ext = fmt.ext;
    }
    const number = String(Number.isFinite(Number(it.index)) ? Number(it.index) : files.length + 1).padStart(2, '0');
    const title = safeFilename(it.title);
    files.push({ name: `${number}${title ? `-${title}` : ''}${ext}`, data });
  }
  const bytes = buildZip(files);
  download(new Blob([bytes], { type: 'application/zip' }), `${name}.zip`);
  return { pages: files.length, bytes: bytes.length };
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** 文件名里不能出现的字符统一换成空格，去掉首尾空白和结尾的点 */
export function safeFilename(raw) {
  return String(raw ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
}

function imageExtension(url) {
  const match = /\.(png|jpe?g|webp|gif|avif)$/i.exec(String(url || '').split(/[?#]/)[0]);
  return match ? `.${match[1].toLowerCase()}` : '.png';
}

// ---------------------------------------------------------------- ZIP
// 自己写一个最小 ZIP（store 模式）：只依赖浏览器自带的 Uint8Array / TextEncoder，
// 不用再 vendor 一个压缩库，也能在 Node 里直接单测（tools/test-export.mjs）。

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const d = date instanceof Date ? date : new Date(date);
  const year = Math.max(1980, d.getFullYear());
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/**
 * 纯函数：files [{ name, data: Uint8Array }] → ZIP 字节。
 * 文件名按 UTF-8 存，并在条目标志里置位（bit 11），中文名解压不会乱码。
 */
export function buildZip(files, { date = new Date() } = {}) {
  if (!files?.length) throw new Error('没有可打包的文件');
  if (files.length > 0xffff) throw new Error('文件太多，ZIP 最多 65535 个条目');
  const encoder = new TextEncoder();
  const stamp = dosDateTime(date);
  const entries = files.map((file) => {
    const name = encoder.encode(file.name);
    const data = file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data);
    return { name, data, crc: crc32(data), offset: 0 };
  });

  const localSize = entries.reduce((sum, e) => sum + 30 + e.name.length + e.data.length, 0);
  const centralSize = entries.reduce((sum, e) => sum + 46 + e.name.length, 0);
  const out = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(out.buffer);
  let p = 0;

  // 本地文件头 + 文件内容
  for (const e of entries) {
    e.offset = p;
    view.setUint32(p, 0x04034b50, true);
    p += 4; // 签名
    view.setUint16(p, 20, true);
    p += 2; // 解压所需版本
    view.setUint16(p, 0x0800, true);
    p += 2; // UTF-8 文件名
    view.setUint16(p, 0, true);
    p += 2; // 0 = store
    view.setUint16(p, stamp.time, true);
    p += 2;
    view.setUint16(p, stamp.date, true);
    p += 2;
    view.setUint32(p, e.crc, true);
    p += 4;
    view.setUint32(p, e.data.length, true);
    p += 4; // 压缩后大小
    view.setUint32(p, e.data.length, true);
    p += 4; // 原始大小
    view.setUint16(p, e.name.length, true);
    p += 2;
    view.setUint16(p, 0, true);
    p += 2; // extra 长度
    out.set(e.name, p);
    p += e.name.length;
    out.set(e.data, p);
    p += e.data.length;
  }

  // 中央目录
  const centralStart = p;
  for (const e of entries) {
    view.setUint32(p, 0x02014b50, true);
    p += 4;
    view.setUint16(p, 20, true);
    p += 2; // 创建版本
    view.setUint16(p, 20, true);
    p += 2; // 解压所需版本
    view.setUint16(p, 0x0800, true);
    p += 2;
    view.setUint16(p, 0, true);
    p += 2;
    view.setUint16(p, stamp.time, true);
    p += 2;
    view.setUint16(p, stamp.date, true);
    p += 2;
    view.setUint32(p, e.crc, true);
    p += 4;
    view.setUint32(p, e.data.length, true);
    p += 4;
    view.setUint32(p, e.data.length, true);
    p += 4;
    view.setUint16(p, e.name.length, true);
    p += 2;
    view.setUint16(p, 0, true);
    p += 2; // extra
    view.setUint16(p, 0, true);
    p += 2; // 注释
    view.setUint16(p, 0, true);
    p += 2; // 分卷号
    view.setUint16(p, 0, true);
    p += 2; // 内部属性
    view.setUint32(p, 0, true);
    p += 4; // 外部属性
    view.setUint32(p, e.offset, true);
    p += 4; // 本地头偏移
    out.set(e.name, p);
    p += e.name.length;
  }
  const centralEnd = p;

  // 中央目录结束记录
  view.setUint32(p, 0x06054b50, true);
  p += 4;
  view.setUint16(p, 0, true);
  p += 2; // 当前分卷
  view.setUint16(p, 0, true);
  p += 2; // 中央目录所在分卷
  view.setUint16(p, entries.length, true);
  p += 2;
  view.setUint16(p, entries.length, true);
  p += 2;
  view.setUint32(p, centralEnd - centralStart, true);
  p += 4;
  view.setUint32(p, centralStart, true);
  p += 4;
  view.setUint16(p, 0, true);
  p += 2; // 注释长度
  return out;
}

// ---------------------------------------------------------------- PDF（jsPDF）
// PDF 交给 jsPDF：一份自包含的 UMD 包，只在真正导出 PDF 时才拉，平时不影响首屏。
// jsPDF 的加密是 PDF 标准安全处理器 V1/R2（RC4 40 位）——能挡住随手打开，
// 挡不住有意破解，这个限制在导出弹窗里也写明了。

let jsPdfLoader = null;

/** 懒加载 jsPDF，返回 jsPDF 构造函数 */
export function loadJsPdf() {
  if (globalThis.jspdf?.jsPDF) return Promise.resolve(globalThis.jspdf.jsPDF);
  if (jsPdfLoader) return jsPdfLoader;
  jsPdfLoader = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/vendor/jspdf.umd.min.js';
    script.async = true;
    script.onload = () => {
      const ctor = globalThis.jspdf?.jsPDF;
      if (ctor) resolve(ctor);
      else reject(new Error('jsPDF 加载完成但没挂上全局，看看 web/vendor/jspdf.umd.min.js'));
    };
    script.onerror = () => {
      jsPdfLoader = null; // 允许下次重试
      reject(new Error('jsPDF 加载失败：/vendor/jspdf.umd.min.js'));
    };
    document.head.appendChild(script);
  });
  return jsPdfLoader;
}

/**
 * 纯函数：给一个 jsPDF 构造函数和已编码的图片，产出 PDF 字节。
 * 拆出来是为了能在 Node 里单测（tools/test-export.mjs），不碰 canvas / DOM。
 * images: [{ data: 'data:image/...;base64,...', format?: 'PNG'|'JPEG', width, height }]（format 缺省按 JPEG 兼容旧调用）
 */
export function buildPdfJs(jsPDF, images, { title = '', password = '' } = {}) {
  if (!images?.length) throw new Error('没有可导出的页面');
  if (password && /[^\x20-\x7E]/.test(password)) {
    // jsPDF 把口令当字节串处理，中文会算出错误的密钥，打开时直接报密码错
    throw new Error('PDF 密码只能用英文、数字和符号');
  }
  const first = images[0];
  const doc = new jsPDF({
    unit: 'pt',
    format: [first.width, first.height],
    ...(password
      ? { encryption: { userPassword: password, ownerPassword: password, userPermissions: ['print'] } }
      : {}),
  });
  if (title) doc.setProperties({ title });
  images.forEach((image, index) => {
    if (index > 0) doc.addPage([image.width, image.height]);
    doc.addImage(image.data, image.format || 'JPEG', 0, 0, image.width, image.height);
  });
  return new Uint8Array(doc.output('arraybuffer'));
}
