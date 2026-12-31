// 修图弹窗：左侧大图 + 顶部图标工具栏，右侧说明 + 提示词 + 操作按钮（不再占底部横条，给画布让位）。
//
// 两条出路：
//   1. 「开始修」：把原图 + 涂鸦合成整页 PNG 交给修图模型，涂鸦标记进画面，靠提示词约束只改标记处；
//   2. 「直接应用涂鸦」：不调用模型，把画好涂鸦的合成图直接存成新版本并设为当前采用图。
// 取色工具：从原图（不含已画的标记层）吸取像素颜色，取完自动切回画笔。
// 坐标全部存图片像素（不是屏幕像素），窗口缩放不会把画歪。

import { html, cls, isTypingTarget, useState, useEffect, useRef } from '../lib.mjs';
import { useLayoutEffect } from 'preact/hooks';
import { EDIT } from '../../config/manga.mjs';
import { Button, IconButton, Modal } from './ui.mjs';

const firstSwatch = (EDIT.swatches || [])[0] || { value: 'red', hex: '#e11d48' };
const MIN_SCALE = 0.1;
const MAX_SCALE = 8;
const clampScale = (s) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));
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
  const [scale, setScale] = useState(1); // 屏幕像素 / 原图像素；1 = 原图 1:1
  const [spaceDown, setSpaceDown] = useState(false);
  const [panning, setPanning] = useState(false);

  const svgRef = useRef(null);
  const imgRef = useRef(null);
  const canvasBoxRef = useRef(null);
  const vpRef = useRef(null);
  const sampleRef = useRef({ src: '', canvas: null });
  const fitModeRef = useRef(true); // true 时窗口尺寸变化自动跟随「适应窗口」
  const anchorRef = useRef(null); // 缩放后要保持锚点不动：{ fracX, fracY, offsetX, offsetY }
  const panRef = useRef(null); // 拖拽平移起点
  const pointersRef = useRef(new Map()); // 触屏多指跟踪
  const pinchRef = useRef(null); // { dist, x, y } 双指捏合上一次的间距与中点

  /** 视口内能完整放下原图的缩放倍率 */
  function computeFitScale(w = natural.w, h = natural.h) {
    const vp = vpRef.current;
    if (!vp || !w || !h) return 1;
    const availW = Math.max(80, vp.clientWidth - 28);
    const availH = Math.max(80, vp.clientHeight - 28);
    return clampScale(Math.min(availW / w, availH / h, 1));
  }

  function fitToView() {
    fitModeRef.current = true;
    anchorRef.current = { resetScroll: true };
    setScale(computeFitScale());
    if (vpRef.current) {
      vpRef.current.scrollLeft = 0;
      vpRef.current.scrollTop = 0;
    }
  }

  /** 缩放到 nextScale（屏幕像素 / 原图像素），保持 clientX/clientY（默认视口中心）下的原图位置不动 */
  function zoomTo(nextScale, clientX, clientY) {
    const target = clampScale(nextScale);
    const vp = vpRef.current;
    const img = imgRef.current;
    if (!vp || !img || !natural.w) {
      fitModeRef.current = false;
      setScale(target);
      return;
    }
    const vpRect = vp.getBoundingClientRect();
    const imgRect = img.getBoundingClientRect();
    const localLeft = vpRect.left + vp.clientLeft;
    const localTop = vpRect.top + vp.clientTop;
    const vx = clientX !== undefined ? clientX - localLeft : vp.clientWidth / 2;
    const vy = clientY !== undefined ? clientY - localTop : vp.clientHeight / 2;
    // 锚点在原图中的归一化坐标（0–1）
    const ax = clientX !== undefined ? clientX : imgRect.left + imgRect.width / 2;
    const ay = clientY !== undefined ? clientY : imgRect.top + imgRect.height / 2;
    const nx = imgRect.width ? (ax - imgRect.left) / imgRect.width : 0.5;
    const ny = imgRect.height ? (ay - imgRect.top) / imgRect.height : 0.5;
    anchorRef.current = { nx, ny, vx, vy };
    fitModeRef.current = false;
    setScale(target);
  }

  function zoomBy(factor, clientX, clientY) {
    zoomTo(scale * factor, clientX, clientY);
  }

  // 缩放渲染完成后同步修正滚动条，让锚点（光标下的细节）留在原屏幕位置
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    anchorRef.current = null;
    if (!anchor) return;
    const vp = vpRef.current;
    const img = imgRef.current;
    if (!vp || !img) return;
    if (anchor.resetScroll) {
      vp.scrollLeft = 0;
      vp.scrollTop = 0;
      return;
    }
    const vpRect = vp.getBoundingClientRect();
    const imgRect = img.getBoundingClientRect();
    const curX = imgRect.left + anchor.nx * imgRect.width - (vpRect.left + vp.clientLeft);
    const curY = imgRect.top + anchor.ny * imgRect.height - (vpRect.top + vp.clientTop);
    vp.scrollLeft += curX - anchor.vx;
    vp.scrollTop += curY - anchor.vy;
  }, [scale, natural.w, natural.h]);

  // 视口尺寸变化时，处于「适应窗口」模式下自动重新铺满
  useEffect(() => {
    if (!open) return;
    const vp = vpRef.current;
    if (!vp || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (fitModeRef.current && natural.w && natural.h) {
        anchorRef.current = { resetScroll: true };
        setScale(computeFitScale());
      }
    });
    ro.observe(vp);
    return () => ro.disconnect();
  }, [open, natural.w, natural.h]);

  // Ctrl + 滚轮以光标为中心缩放（原生 passive:false 拦截，阻止浏览器整页缩放）
  useEffect(() => {
    if (!open) return;
    const vp = vpRef.current;
    if (!vp) return;
    const onWheel = (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      zoomBy(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX, e.clientY);
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  });

  // 换一页 / 重新打开：清空涂鸦和输入，重置为适应窗口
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
    panRef.current = null;
    setPanning(false);
    setSpaceDown(false);
    fitModeRef.current = true;
    setScale(computeFitScale());
  }, [open, base?.id]);

  // 快捷键：Ctrl+Z 撤回涂鸦、Ctrl +/-/0 缩放、按住空格临时切到手型平移（capture 阶段拦下，别影响编辑器整页撤销/缩放）
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.code === 'Space' && !isTypingTarget(e.target)) {
        e.preventDefault();
        setSpaceDown(true);
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = String(e.key).toLowerCase();
      if (key === 'z') {
        if (isTypingTarget(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
        setShapes((list) => list.slice(0, -1));
      } else if (key === '=' || key === '+') {
        e.preventDefault();
        zoomBy(1.25);
      } else if (key === '-') {
        e.preventDefault();
        zoomBy(1 / 1.25);
      } else if (key === '0') {
        e.preventDefault();
        fitToView();
      }
    };
    const onKeyUp = (e) => {
      if (e.code === 'Space') setSpaceDown(false);
    };
    const onBlur = () => {
      setSpaceDown(false);
      panRef.current = null;
      setPanning(false);
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
    };
  });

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

  /** 以屏幕点 (clientX, clientY) 为中心按比例缩放（函数式更新，适合双指连续触发） */
  function zoomByAt(factor, clientX, clientY) {
    const vp = vpRef.current;
    const img = imgRef.current;
    if (!vp || !img || !natural.w) return;
    const vpRect = vp.getBoundingClientRect();
    const imgRect = img.getBoundingClientRect();
    const vx = clientX !== undefined ? clientX - (vpRect.left + vp.clientLeft) : vp.clientWidth / 2;
    const vy = clientY !== undefined ? clientY - (vpRect.top + vp.clientTop) : vp.clientHeight / 2;
    const ax = clientX !== undefined ? clientX : imgRect.left + imgRect.width / 2;
    const ay = clientY !== undefined ? clientY : imgRect.top + imgRect.height / 2;
    anchorRef.current = {
      nx: imgRect.width ? (ax - imgRect.left) / imgRect.width : 0.5,
      ny: imgRect.height ? (ay - imgRect.top) / imgRect.height : 0.5,
      vx,
      vy,
    };
    fitModeRef.current = false;
    setScale((prev) => clampScale(prev * factor));
  }

  function trackDown(e) {
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      // 第二根手指落下：取消画了一半的笔迹，切到双指缩放 + 平移
      setDraft(null);
      panRef.current = null;
      setPanning(false);
      const [a, b] = [...pointersRef.current.values()];
      pinchRef.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      try {
        for (const id of pointersRef.current.keys()) svgRef.current?.setPointerCapture?.(id);
      } catch {
        /* 忽略不支持捕获的情况 */
      }
    }
  }

  function trackMove(e) {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pinch = pinchRef.current;
    if (!pinch || pointersRef.current.size < 2) return;
    const [a, b] = [...pointersRef.current.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const x = (a.x + b.x) / 2;
    const y = (a.y + b.y) / 2;
    const dx = x - pinch.x;
    const dy = y - pinch.y;
    const vp = vpRef.current;
    if (vp) {
      vp.scrollLeft -= dx;
      vp.scrollTop -= dy;
    }
    if (Math.abs(dist - pinch.dist) > 1) zoomByAt(dist / pinch.dist, x, y);
    pinchRef.current = { dist, x, y };
  }

  function trackUp(e) {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
  }

  function begin(event) {
    const vp = vpRef.current;
    if (pinchRef.current || pointersRef.current.size >= 2) return;
    const isPan = tool === 'pan' || event.button === 1 || (event.button === 0 && spaceDown);
    if (isPan && vp) {
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      panRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: vp.scrollLeft, top: vp.scrollTop };
      setPanning(true);
      return;
    }
    if (busy || event.button !== 0 || spaceDown) return;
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
    if (pinchRef.current) return;
    if (panRef.current) {
      const pan = panRef.current;
      const vp = vpRef.current;
      if (vp) {
        vp.scrollLeft = pan.left - (event.clientX - pan.x);
        vp.scrollTop = pan.top - (event.clientY - pan.y);
      }
      return;
    }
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

  function end(event) {
    trackUp(event || {});
    if (panRef.current) {
      if (event?.currentTarget?.releasePointerCapture && event.pointerId !== undefined) {
        try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* 忽略已释放的指针 */ }
      }
      panRef.current = null;
      setPanning(false);
      return;
    }
    if (pinchRef.current) {
      setDraft(null);
      return;
    }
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
            <${IconButton}
              icon="hand"
              label="抓手"
              title="抓手：拖动画面平移视图，不画标记；触屏也可随时用两根手指捏合缩放、移动画面"
              variant=${tool === 'pan' ? 'on' : undefined}
              onClick=${() => setTool(tool === 'pan' ? 'brush' : 'pan')}
            />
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
          <span class="edit-tool-sep"></span>
          <div class="edit-zoom-group" title="Ctrl + 滚轮缩放 · 空格/鼠标中键拖动平移">
            <${IconButton}
              icon="minus"
              label="缩小"
              title="缩小 (Ctrl + -)"
              variant="ghost"
              disabled=${scale <= MIN_SCALE + 1e-6}
              onClick=${() => zoomBy(1 / 1.25)}
            />
            <button
              type="button"
              class="edit-zoom-val"
              title="当前缩放比例（100% = 原图像素），点击恢复「适应窗口」"
              onClick=${fitToView}
            >${Math.round(scale * 100)}%</button>
            <${IconButton}
              icon="plus"
              label="放大"
              title="放大 (Ctrl + +)"
              variant="ghost"
              disabled=${scale >= MAX_SCALE - 1e-6}
              onClick=${() => zoomBy(1.25)}
            />
            <button
              type="button"
              class="edit-zoom-11"
              title="按原图 1:1 像素显示，方便处理小细节"
              onClick=${() => zoomTo(1)}
            >1:1</button>
            <${IconButton}
              icon="maximize"
              label="适应窗口"
              title="适应窗口 (Ctrl + 0)"
              variant="ghost"
              onClick=${fitToView}
            />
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

        <div class="edit-viewport" ref=${vpRef}>
          <div
            class="edit-canvas"
            ref=${canvasBoxRef}
            style=${natural.w ? { width: `${Math.round(natural.w * scale)}px`, height: `${Math.round(natural.h * scale)}px` } : undefined}
          >
            <img
              ref=${imgRef}
              src=${base?.image || ''}
              alt=""
              draggable="false"
              onLoad=${(e) => {
                sampleRef.current = { src: '', canvas: null };
                const w = e.currentTarget.naturalWidth;
                const h = e.currentTarget.naturalHeight;
                setNatural({ w, h });
                if (fitModeRef.current) {
                  anchorRef.current = { resetScroll: true };
                  setScale(computeFitScale(w, h));
                }
              }}
            />
            <svg
              ref=${svgRef}
              class=${cls('edit-draw', tool === 'pick' && 'picking', (spaceDown || tool === 'pan' || panning) && (panning ? 'panning' : 'pan-ready'))}
              viewBox=${`0 0 ${natural.w || 1} ${natural.h || 1}`}
              onPointerDownCapture=${(e) => {
                trackDown(e);
                if (pointersRef.current.size >= 2) e.stopPropagation();
              }}
              onPointerDown=${begin}
              onPointerMove=${(e) => { trackMove(e); move(e); }}
              onPointerUp=${end}
              onPointerCancel=${end}
              onPointerLeave=${(e) => { setHoverHex(''); if (e.pointerType !== 'touch' && !panRef.current && !pinchRef.current) end(e); }}
            >
              ${shapes.map((shape, index) => renderShape(shape, `s${index}`))}
              ${draft ? renderShape(draft, 'draft') : null}
            </svg>
          </div>
        </div>
      </div>

      <aside class="edit-side">
        <div class="edit-tip">
          <span class="edit-tip-text">框选或画笔涂鸦后，在下方写修改内容点「开始修」交给模型。也可以先用「取色」吸原图颜色，用画笔把要改的地方涂掉后直接应用涂鸦，不走模型。</span>
          ${!canEdit ? html`<div class="edit-side-warn">未配置修图模型，「开始修」不可用，仍可直接应用涂鸦。</div>` : null}
        </div>

        <div class="edit-prompt-field">
          <div class="edit-side-label">修改要求 <span class="hint edit-side-label-hint">（交给模型修时必填）</span></div>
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
          >${starting ? '提交中…' : html`<span>开始修<span class="btn-sub">（交给模型）</span></span>`}</${Button}>
          <${Button}
            variant="default"
            icon="check"
            disabled=${busy || !shapes.length}
            title=${shapes.length ? '不调用模型，把当前画好涂鸦的图片直接存成新版本并设为当前采用' : '先用画笔或框工具在图上画点内容再直接应用'}
            onClick=${applyDoodle}
          >${applying ? '保存中…' : html`<span>直接应用<span class="btn-sub">涂鸦（不走模型）</span></span>`}</${Button}>
        </div>

        <div class="edit-side-foot">
          <div>当前共 ${shapes.length} 笔涂鸦标记</div>
          <div class="edit-foot-kbd"><span class="k">Ctrl</span>+滚轮 缩放 · 按住 <span class="k">空格</span> 拖动平移 · <span class="k">Ctrl</span>+<span class="k">Z</span> 撤回</div>
          <div class="edit-foot-touch">双指捏合缩放/平移 · 点「抓手」单指拖动视图</div>
        </div>
      </aside>
    </div>
  </${Modal}>`;
}
