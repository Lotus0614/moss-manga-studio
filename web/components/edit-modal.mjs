// 修图弹窗：左侧大图 + 顶部图标工具栏，右侧说明 + 提示词 + 操作按钮（不再占底部横条，给画布让位）。
//
// 两条出路：
//   1. 「开始修」：把原图 + 涂鸦合成整页 PNG 交给修图模型，涂鸦标记进画面，靠提示词约束只改标记处；
//   2. 「直接应用涂鸦」：不调用模型，把画好涂鸦的合成图直接存成新版本并设为当前采用图。
// 取色工具：从原图（不含已画的标记层）吸取像素颜色，取完自动切回画笔。
// 坐标全部存图片像素（不是屏幕像素），窗口缩放不会把画歪。

import { html, cls, isTypingTarget, useState, useEffect, useRef } from '../lib.mjs';
import { EDIT } from '../../config/manga.mjs';
import { Button, IconButton, Modal } from './ui.mjs';

const firstSwatch = (EDIT.swatches || [])[0] || { value: 'red', hex: '#e11d48' };
const TOOL_ICONS = { rect: 'rect', ellipse: 'ellipse', brush: 'brush' };
const TOOL_TITLES = {
  rect: '方框：框选要修改的矩形区域',
  ellipse: '圆圈：圈出要修改的区域',
  brush: '画笔：涂鸦标记位置，或用取到的颜色直接涂改',
};

export default function EditModal({ open, base, canEdit = true, onClose, onStart, onApplyDoodle }) {
  const [tool, setTool] = useState(EDIT.tools[0]?.value || 'rect');
  const [paint, setPaint] = useState({ value: firstSwatch.value, hex: firstSwatch.hex });
  const [size, setSize] = useState(6);
  const [shapes, setShapes] = useState([]);
  const [draft, setDraft] = useState(null);
  const [prompt, setPrompt] = useState('');
  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const [starting, setStarting] = useState(false);
  const [applying, setApplying] = useState(false);
  const [hoverHex, setHoverHex] = useState('');

  const svgRef = useRef(null);
  const imgRef = useRef(null);
  const sampleRef = useRef({ src: '', canvas: null });

  // 换一页 / 重新打开：清空涂鸦和输入
  useEffect(() => {
    if (!open) return;
    setShapes([]);
    setDraft(null);
    setPrompt('');
    setStarting(false);
    setApplying(false);
    setHoverHex('');
    setTool(EDIT.tools[0]?.value || 'rect');
    sampleRef.current = { src: '', canvas: null };
  }, [open, base?.id]);

  // Ctrl+Z 撤回：capture 阶段拦下，别让编辑器把整页撤销掉（Esc 关闭由 Modal 统一处理）
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 'z') {
        // 在提示词框里打字时，撤销的是刚打的字，不是画上去的标记
        if (isTypingTarget(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
        setShapes((list) => list.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  if (!open) return null;

  const busy = starting || applying;

  /**
   * 屏幕坐标 → 图片像素坐标。
   * 量的是 <img> 的盒子（.edit-canvas 通过 flex:none + width:fit-content 紧贴 img，SVG 与 img 同尺寸）。
   */
  function toImage(event) {
    const box = imgRef.current?.getBoundingClientRect();
    if (!box || !box.width || !natural.w) return null;
    const x = ((event.clientX - box.left) / box.width) * natural.w;
    const y = ((event.clientY - box.top) / box.height) * natural.h;
    return [Math.round(Math.max(0, Math.min(natural.w, x))), Math.round(Math.max(0, Math.min(natural.h, y)))];
  }

  /** 从原图读像素颜色（离屏 canvas 缓存原图像素，不受已画 SVG 标记影响） */
  function samplePixel(event) {
    const img = imgRef.current;
    const point = toImage(event);
    if (!img || !point || !natural.w || !natural.h) return '';
    try {
      const cache = sampleRef.current;
      if (cache.src !== (base?.image || '') || !cache.canvas) {
        const canvas = document.createElement('canvas');
        canvas.width = natural.w;
        canvas.height = natural.h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, natural.w, natural.h);
        sampleRef.current = { src: base?.image || '', canvas };
      }
      const ctx = sampleRef.current.canvas.getContext('2d', { willReadFrequently: true });
      const px = Math.min(natural.w - 1, Math.max(0, point[0]));
      const py = Math.min(natural.h - 1, Math.max(0, point[1]));
      const [r, g, b] = ctx.getImageData(px, py, 1, 1).data;
      return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
    } catch {
      return '';
    }
  }

  function begin(event) {
    if (busy || event.button !== 0) return;
    if (tool === 'pick') {
      const hex = samplePixel(event);
      if (hex) {
        setPaint({ value: 'custom', hex });
        setHoverHex('');
        setTool('brush');
      }
      return;
    }
    const point = toImage(event);
    if (!point) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const [x, y] = point;
    if (tool === 'brush') setDraft({ tool, color: paint.value, hex: paint.hex, size, points: [[x, y]] });
    else setDraft({ tool, color: paint.value, hex: paint.hex, size, x1: x, y1: y, x2: x, y2: y });
  }

  function move(event) {
    if (tool === 'pick' && !busy) {
      setHoverHex(samplePixel(event));
      return;
    }
    if (!draft) return;
    const point = toImage(event);
    if (!point) return;
    const [x, y] = point;
    setDraft((shape) => {
      if (!shape) return shape;
      if (shape.tool === 'brush') return { ...shape, points: [...shape.points, point] };
      return { ...shape, x2: x, y2: y };
    });
  }

  function end() {
    if (!draft) return;
    const isLine = draft.tool === 'brush' ? draft.points.length > 1 : Math.abs(draft.x2 - draft.x1) > 3 && Math.abs(draft.y2 - draft.y1) > 3;
    if (isLine) setShapes((list) => [...list, draft]);
    setDraft(null);
  }

  /** 把原图和涂鸦合成一张整页 PNG（图片原始分辨率） */
  async function compose() {
    const img = imgRef.current;
    if (!img || !natural.w) return '';
    const canvas = document.createElement('canvas');
    canvas.width = natural.w;
    canvas.height = natural.h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, natural.w, natural.h);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const shape of shapes) {
      ctx.strokeStyle = shape.hex;
      ctx.lineWidth = shape.size;
      if (shape.tool === 'rect') {
        ctx.strokeRect(
          Math.min(shape.x1, shape.x2),
          Math.min(shape.y1, shape.y2),
          Math.abs(shape.x2 - shape.x1),
          Math.abs(shape.y2 - shape.y1)
        );
      } else if (shape.tool === 'ellipse') {
        const cx = (shape.x1 + shape.x2) / 2;
        const cy = (shape.y1 + shape.y2) / 2;
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.abs(shape.x2 - shape.x1) / 2, Math.abs(shape.y2 - shape.y1) / 2, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.beginPath();
        shape.points.forEach(([x, y], index) => (index ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
      }
    }
    return canvas.toDataURL('image/png');
  }

  async function start() {
    const text = prompt.trim();
    if (!text || busy || !canEdit) return;
    setStarting(true);
    try {
      const overlay = await compose();
      await onStart?.({ prompt: text, overlay, marks: shapes.map(({ tool: kind, color: value }) => ({ tool: kind, color: value })) });
    } finally {
      setStarting(false);
    }
  }

  async function applyDoodle() {
    if (!shapes.length || busy) return;
    setApplying(true);
    try {
      const overlay = await compose();
      await onApplyDoodle?.({ overlay });
    } finally {
      setApplying(false);
    }
  }

  function renderShape(shape, key) {
    const common = { stroke: shape.hex, 'stroke-width': shape.size, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
    if (shape.tool === 'rect') {
      return html`<rect
        key=${key}
        x=${Math.min(shape.x1, shape.x2)}
        y=${Math.min(shape.y1, shape.y2)}
        width=${Math.abs(shape.x2 - shape.x1)}
        height=${Math.abs(shape.y2 - shape.y1)}
        ...${common}
      />`;
    }
    if (shape.tool === 'ellipse') {
      return html`<ellipse
        key=${key}
        cx=${(shape.x1 + shape.x2) / 2}
        cy=${(shape.y1 + shape.y2) / 2}
        rx=${Math.abs(shape.x2 - shape.x1) / 2}
        ry=${Math.abs(shape.y2 - shape.y1) / 2}
        ...${common}
      />`;
    }
    return html`<polyline key=${key} points=${shape.points.map(([x, y]) => `${x},${y}`).join(' ')} ...${common} />`;
  }

  return html`<${Modal}
    open=${open}
    title="修图与涂鸦"
    tag=${base?.id ? `基于 ${base.id}` : ''}
    onClose=${onClose}
    width="wide"
    class="edit-modal"
    closeDisabled=${busy}
  >
    <div class="edit-layout">
      <div class="edit-main">
        <div class="edit-tools">
          <div class="edit-tool-group">
            ${(EDIT.tools || []).map(
              (item) => html`<${IconButton}
                key=${item.value}
                icon=${TOOL_ICONS[item.value] || 'rect'}
                label=${item.label}
                title=${TOOL_TITLES[item.value] || item.label}
                variant=${tool === item.value ? 'on' : undefined}
                onClick=${() => setTool(item.value)}
              />`
            )}
            <${IconButton}
              icon="pipette"
              label="取色"
              title="取色：点原图吸取颜色（不含已画的框线），取完自动切到画笔；再点一下取消取色回画笔"
              variant=${tool === 'pick' ? 'on' : undefined}
              onClick=${() => setTool(tool === 'pick' ? 'brush' : 'pick')}
            />
          </div>
          <span class="edit-tool-sep"></span>
          <label class="edit-size-ctl" title="画笔 / 方框 / 圆圈线宽（像素）">
            <span>粗细</span>
            <input type="range" min="2" max="28" step="1" value=${size} onInput=${(e) => setSize(Number(e.currentTarget.value))} />
            <span class="mono small edit-size-val">${size}</span>
          </label>
          <span class="edit-tool-sep"></span>
          <div class="edit-swatches">
            ${(EDIT.swatches || []).map(
              (item) => html`<button
                type="button"
                class=${cls('sw', paint.value === item.value && 'on')}
                style=${`background:${item.hex}`}
                title=${`${item.label}色`}
                aria-label=${`${item.label}色`}
                onClick=${() => setPaint({ value: item.value, hex: item.hex })}
              ></button>`
            )}
            <input
              class=${cls('sw-pick', paint.value === 'custom' && 'on')}
              type="color"
              value=${paint.hex}
              title="自定义颜色"
              onInput=${(e) => setPaint({ value: 'custom', hex: e.currentTarget.value })}
            />
            <span class="mono small edit-hex" title="当前画笔颜色（取色时先显示悬停像素色）">${tool === 'pick' && hoverHex ? hoverHex : paint.hex}</span>
          </div>
          <div class="spacer" style="flex:1"></div>
          <${IconButton}
            icon="undo"
            label="撤回"
            title="撤回上一笔 (Ctrl+Z)"
            variant="ghost"
            disabled=${busy || !shapes.length}
            onClick=${() => setShapes((list) => list.slice(0, -1))}
          />
          <${IconButton}
            icon="trash"
            label="清空涂鸦"
            title="清空所有涂鸦标记"
            variant="ghost"
            disabled=${busy || !shapes.length}
            onClick=${() => setShapes([])}
          />
        </div>

        <div class="edit-viewport">
          <div class="edit-canvas">
            <img
              ref=${imgRef}
              src=${base?.image || ''}
              alt=""
              onLoad=${(e) => {
                sampleRef.current = { src: '', canvas: null };
                setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight });
              }}
            />
            <svg
              ref=${svgRef}
              class=${cls('edit-draw', tool === 'pick' && 'picking')}
              viewBox=${`0 0 ${natural.w || 1} ${natural.h || 1}`}
              onPointerDown=${begin}
              onPointerMove=${move}
              onPointerUp=${end}
              onPointerCancel=${end}
              onPointerLeave=${() => { setHoverHex(''); end(); }}
            >
              ${shapes.map((shape, index) => renderShape(shape, `s${index}`))}
              ${draft ? renderShape(draft, 'draft') : null}
            </svg>
          </div>
        </div>
      </div>

      <aside class="edit-side">
        <div class="edit-tip">
          框选或画笔涂鸦后，在下方写修改内容点「开始修」交给模型。也可以先用「取色」吸原图颜色，用画笔把要改的地方涂掉后直接应用涂鸦，不走模型。
          ${!canEdit ? html`<div class="edit-side-warn">未配置修图模型，「开始修」不可用，仍可直接应用涂鸦。</div>` : null}
        </div>

        <div class="edit-prompt-field">
          <div class="edit-side-label">修改要求 <span class="hint">（交给模型修时必填）</span></div>
          <textarea
            class="textarea edit-prompt"
            value=${prompt}
            placeholder="例如：把框里气泡的尾巴删掉；把涂掉的区域补成自然的皮肤与背景"
            onInput=${(e) => setPrompt(e.currentTarget.value)}
          ></textarea>
        </div>

        <div class="edit-side-btns">
          <${Button}
            variant="primary"
            icon="wand"
            disabled=${busy || !canEdit || !prompt.trim()}
            title=${!canEdit ? '未配置修图模型，仍可用下方「直接应用涂鸦」' : '把涂鸦标记和修改要求交给修图模型生成'}
            onClick=${start}
          >${starting ? '提交中…' : '开始修（交给模型）'}</${Button}>
          <${Button}
            variant="default"
            icon="check"
            disabled=${busy || !shapes.length}
            title=${shapes.length ? '不调用模型，把当前画好涂鸦的图片直接存成新版本并设为当前采用' : '先用画笔或框工具在图上画点内容再直接应用'}
            onClick=${applyDoodle}
          >${applying ? '保存中…' : '直接应用涂鸦（不走模型）'}</${Button}>
        </div>

        <div class="edit-side-foot">
          <div>当前共 ${shapes.length} 笔涂鸦标记</div>
          <div><span class="k">Ctrl</span>+<span class="k">Z</span> 撤回上一笔 · <span class="k">Esc</span> 关闭弹窗</div>
        </div>
      </aside>
    </div>
  </${Modal}>`;
}
