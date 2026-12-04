// PDF 组装的结构自测：不依赖浏览器，把 vendor 里的 jsPDF 在 Node 里跑起来，
// 检查页数、图片直嵌、加密字典和「图片字节确实被加密了」。
//   node tools/test-export.mjs

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildPdfJs, buildZip, crc32, pagesInRange, safeFilename } from '../web/components/export.mjs';

// 一个 1×1 的 JPEG，够检查 DCTDecode 直嵌和加密是否生效
const jpegDataUrl =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
const jpegBytes = Buffer.from(jpegDataUrl.split(',')[1], 'base64');
// 取图片本体中间一小段做指纹，加密后这段不应该原样出现
const jpegFingerprint = jpegBytes.subarray(20, 60);

/** 把 UMD 包在 Node 里当 CommonJS 跑一遍（浏览器里是 <script> 直接挂到 window.jspdf） */
async function loadJsPdf() {
  const code = await readFile(new URL('../web/vendor/jspdf.umd.min.js', import.meta.url), 'utf8');
  const mod = { exports: {} };
  new Function('module', 'exports', 'globalThis', code)(mod, mod.exports, globalThis);
  const ctor = mod.exports.jsPDF || globalThis.jspdf?.jsPDF;
  assert.equal(typeof ctor, 'function', 'jsPDF 应该能从 vendor 包里加载出来');
  return ctor;
}

const jsPDF = await loadJsPdf();
const images = [
  { data: jpegDataUrl, width: 768, height: 1280 },
  { data: jpegDataUrl, width: 768, height: 1280 },
];

// ---------------------------------------------------------------- 不加密
const plain = buildPdfJs(jsPDF, images, { title: '测试章节' });
const plainText = Buffer.from(plain).toString('latin1');

assert.ok(plainText.startsWith('%PDF-'), 'PDF 头');
assert.ok(plainText.trimEnd().endsWith('%%EOF'), 'PDF 尾');
assert.match(plainText, /\/Count\s+2/, '页数正确');
assert.match(plainText, /\/Filter\s*\/DCTDecode/, '图片是直嵌 JPEG，没重新编码');
assert.match(plainText, /\/MediaBox\s*\[\s*0\s+0\s+768\.?\s+1280\.?\s*\]/, '页面尺寸跟原图一致');
assert.ok(!plainText.includes('/Encrypt'), '没给密码就不该有 Encrypt 字典');
assert.ok(Buffer.from(plain).includes(jpegFingerprint), '图片字节原样在 PDF 里');

console.log(`PDF 自测通过：${images.length} 页，${plain.length} 字节，未加密`);

// ---------------------------------------------------------------- 加密
const locked = buildPdfJs(jsPDF, images, { title: '测试章节', password: 'hunter2' });
const lockedText = Buffer.from(locked).toString('latin1');

assert.match(lockedText, /\/Encrypt\s+\d+\s+0\s+R/, '有 Encrypt 字典引用');
assert.match(lockedText, /\/Filter\s*\/Standard/, '标准安全处理器');
assert.match(lockedText, /\/V\s+1/, 'V 1（RC4）');
assert.match(lockedText, /\/R\s+2/, 'R 2');
assert.match(lockedText, /\/Count\s+2/, '加密不影响页数');
assert.ok(!Buffer.from(locked).includes(jpegFingerprint), '图片字节已经被加密，不再是明文');

assert.throws(() => buildPdfJs(jsPDF, images, { password: '中文密码' }), /英文/, '非 ASCII 密码要早点拒绝');
assert.throws(() => buildPdfJs(jsPDF, [], {}), /没有可导出的页面/);

console.log(`PDF 加密自测通过：${locked.length} 字节，/Filter /Standard /V 1 /R 2`);

// ---------------------------------------------------------------- 导出范围
const bookPages = [1, 2, 3, 4, 5, 6, 7, 8].map((index) => ({ index, image: `/media/x/p${index}.png` }));
const pick = (from, to) => pagesInRange(bookPages, from, to).map((p) => p.index);

assert.deepEqual(pick(1, 8), [1, 2, 3, 4, 5, 6, 7, 8], '整本');
assert.deepEqual(pick(3, 5), [3, 4, 5], '中间一段（两端都含）');
assert.deepEqual(pick(5, 3), [3, 4, 5], '范围反了自动换正');
assert.deepEqual(pick(7, 7), [7], '单页');
assert.deepEqual(pick(4, 99), [4, 5, 6, 7, 8], '结束页超出就截到最后一页');
assert.deepEqual(pick(0, 2), [1, 2], '起始页超出就从前一页开始');
assert.deepEqual(pagesInRange([], 1, 3), [], '空列表');

const withHoles = [{ index: 1, image: 'a' }, { index: 2 }, { index: 3, image: 'c' }];
assert.deepEqual(
  pagesInRange(withHoles, 1, 3).map((p) => p.index),
  [1, 2, 3],
  '没图的页也在范围内，交给下游跳过'
);

console.log(`导出范围自测通过：${bookPages.length} 页的书，取 3–5 得到 3 页`);

// ---------------------------------------------------------------- ZIP
const zipFiles = [
  { name: '01-封面.png', data: jpegBytes },
  { name: '02.png', data: Uint8Array.from([0, 1, 2, 3, 255, 254]) },
];
const zip = buildZip(zipFiles, { date: new Date(2024, 4, 6, 7, 8, 10) });
const zview = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
const decoder = new TextDecoder();
const eocdOffset = zip.length - 22;

assert.equal(zview.getUint32(0, true), 0x04034b50, '本地文件头签名');
assert.equal(zview.getUint32(eocdOffset, true), 0x06054b50, '中央目录结束记录签名');
assert.equal(zview.getUint16(eocdOffset + 10, true), zipFiles.length, '条目总数');
const centralOffset = zview.getUint32(eocdOffset + 16, true);
const centralSize = zview.getUint32(eocdOffset + 12, true);
assert.equal(centralOffset + centralSize, eocdOffset, '中央目录紧贴 EOCD');

// 顺序读本地头，核对文件名、UTF-8 标志、store 方式和字节内容
let offset = 0;
for (const file of zipFiles) {
  assert.equal(zview.getUint32(offset, true), 0x04034b50, '本地头签名');
  assert.equal(zview.getUint16(offset + 6, true) & 0x0800, 0x0800, '文件名标了 UTF-8');
  assert.equal(zview.getUint16(offset + 8, true), 0, 'store 模式');
  const crc = zview.getUint32(offset + 14, true);
  const size = zview.getUint32(offset + 18, true);
  const nameLen = zview.getUint16(offset + 26, true);
  const extraLen = zview.getUint16(offset + 28, true);
  const name = decoder.decode(zip.subarray(offset + 30, offset + 30 + nameLen));
  const body = zip.subarray(offset + 30 + nameLen + extraLen, offset + 30 + nameLen + extraLen + size);
  assert.equal(name, file.name, '文件名按 UTF-8 原样写入');
  assert.equal(size, file.data.length, '大小跟原文件一致');
  assert.equal(crc, crc32(file.data), 'CRC32 正确');
  assert.deepEqual([...body], [...file.data], '字节原样写入');
  offset += 30 + nameLen + extraLen + size;
}
assert.equal(offset, centralOffset, '本地头 + 内容正好接上中央目录');

// 中央目录里的文件名也要能读出来
const firstNameBytes = new TextEncoder().encode(zipFiles[0].name).length;
assert.equal(decoder.decode(zip.subarray(centralOffset + 46, centralOffset + 46 + firstNameBytes)), zipFiles[0].name);
assert.throws(() => buildZip([]), /没有可打包的文件/);
assert.equal(safeFilename(' a/b:c*?  '), 'a b c', '非法字符换成空格并去掉首尾空白');
assert.equal(safeFilename('结尾有点...'), '结尾有点', '去掉结尾的点');

console.log(`ZIP 自测通过：${zipFiles.length} 个文件，${zip.length} 字节，store + UTF-8 文件名`);
