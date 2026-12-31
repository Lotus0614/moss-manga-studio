// 统一 UI 小件：图标、按钮、图标按钮、弹窗、设置分区、折叠块、参数友好名。
// 页面只传 variant / icon / label，不重复写样式和关闭逻辑。

import { html, cls, useState, useEffect, useRef } from '../lib.mjs';

const ICONS = {
  folder: html`<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />`,
  'arrow-left': html`<path d="M19 12H5" /><path d="m12 19-7-7 7-7" />`,
  users: html`<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />`,
  sliders: html`<line x1="21" x2="14" y1="4" y2="4" /><line x1="10" x2="3" y1="4" y2="4" /><line x1="21" x2="12" y1="12" y2="12" /><line x1="8" x2="3" y1="12" y2="12" /><line x1="21" x2="16" y1="20" y2="20" /><line x1="12" x2="3" y1="20" y2="20" /><line x1="14" x2="14" y1="2" y2="6" /><line x1="8" x2="8" y1="10" y2="14" /><line x1="16" x2="16" y1="18" y2="22" />`,
  settings: html`<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" />`,
  moon: html`<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />`,
  sun: html`<circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />`,
  undo: html`<path d="M3 7v6h6" /><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />`,
  download: html`<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" x2="12" y1="15" y2="3" />`,
  wand: html`<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72Z" /><path d="m14 7 3 3" /><path d="M5 6v4" /><path d="M19 14v4" /><path d="M10 2v2" /><path d="M7 8H3" /><path d="M21 16h-4" /><path d="M11 3H9" />`,
  sparkles: html`<path d="m12 3-1.9 5.8a2 2 0 0 1-1.287 1.288L3 12l5.8 1.9a2 2 0 0 1 1.288 1.287L12 21l1.9-5.8a2 2 0 0 1 1.287-1.288L21 12l-5.8-1.9a2 2 0 0 1-1.288-1.287Z" /><path d="M5 3v4" /><path d="M19 17v4" /><path d="M3 5h4" /><path d="M17 19h4" />`,
  play: html`<polygon points="6 3 20 12 6 21 6 3" />`,
  plus: html`<path d="M12 5v14M5 12h14" />`,
  minus: html`<path d="M5 12h14" />`,
  maximize: html`<path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />`,
  rect: html`<rect x="4" y="4" width="16" height="16" rx="1.5" />`,
  ellipse: html`<ellipse cx="12" cy="12" rx="9" ry="6.5" />`,
  brush: html`<path d="m9.06 11.9 8.07-8.06a2.85 2.85 0 1 1 4.03 4.03l-8.06 8.08" /><path d="M7.07 14.94c-1.66 0-3 1.35-3 3.02 0 1.33-2.5 1.52-2 2.02 1.08 1.1 2.49 2.02 4 2.02 2.2 0 4-1.8 4-4.04a3.01 3.01 0 0 0-3-3.02z" />`,
  pipette: html`<path d="m2 22 1-1h3l9-9" /><path d="M3 21v-3l9-9" /><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z" />`,
  trash: html`<path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><line x1="10" x2="10" y1="11" y2="17" /><line x1="14" x2="14" y1="11" y2="17" />`,
  archive: html`<rect x="3" y="3" width="18" height="5" rx="1" /><path d="M5 8v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8" /><path d="M10 12h4" />`,
  'archive-restore': html`<rect x="3" y="3" width="18" height="5" rx="1" /><path d="M5 8v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8" /><path d="m9 15 3-3 3 3" /><path d="M12 12v5" />`,
  upload: html`<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" x2="12" y1="3" y2="15" />`,
  refresh: html`<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" /><path d="M8 16H3v5" />`,
  x: html`<path d="M18 6 6 18M6 6l12 12" />`,
  check: html`<path d="M20 6 9 17l-5-5" />`,
  copy: html`<rect width="14" height="14" x="8" y="8" rx="2" ry="2" /><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />`,
  'chevron-left': html`<path d="m15 18-6-6 6-6" />`,
  'chevron-right': html`<path d="m9 18 6-6-6-6" />`,
  'chevron-down': html`<path d="m6 9 6 6 6-6" />`,
  'chevron-up': html`<path d="m18 15-6-6-6 6" />`,
  help: html`<circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><path d="M12 17h.01" />`,
  external: html`<path d="M15 3h6v6" /><path d="M10 14 21 3" /><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />`,
  list: html`<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />`,
  eye: html`<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" />`,
  'eye-off': html`<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" /><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" /><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61" /><line x1="2" x2="22" y1="2" y2="22" />`,
  hand: html`<path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2" /><path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2" /><path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8" /><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />`,
  edit: html`<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" /><path d="m15 5 4 4" />`,
  layers: html`<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" /><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" /><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" />`,
  image: html`<rect width="18" height="18" x="3" y="3" rx="2" ry="2" /><circle cx="9" cy="9" r="2" /><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />`,
};

export function Icon({ name, size = 16, class: className }) {
  return html`<svg
    class=${cls('icon', className)}
    width=${size}
    height=${size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >${ICONS[name] || null}</svg>`;
}

const BUTTON_VARIANTS = { primary: 'inv', subtle: 'accent', ghost: 'ghost', danger: 'danger' };
const ICON_VARIANTS = { danger: 'danger', ghost: 'ghost', on: 'on', primary: 'primary' };

/** 统一文字按钮：variant = default | primary | ghost | subtle | danger；iconOnlyMobile 时窄屏自动收起文字只留图标 */
export function Button({ icon, iconRight, variant = 'default', size, iconOnlyMobile = false, class: className, children, type = 'button', ...rest }) {
  return html`<button
    type=${type}
    class=${cls('btn', BUTTON_VARIANTS[variant], size === 'sm' && 'sm', iconOnlyMobile && 'btn-collapse-label', className)}
    ...${rest}
  >
    ${icon ? html`<${Icon} name=${icon} size=${size === 'sm' ? 14 : 16} />` : null}
    ${iconOnlyMobile ? html`<span class="btn-label">${children}</span>` : children}
    ${iconRight ? html`<${Icon} name=${iconRight} size=${size === 'sm' ? 14 : 16} />` : null}
  </button>`;
}

/** 统一图标按钮：必须有 label 或 title，自动补 aria-label / 悬停提示 */
export function IconButton({ icon, label, title, variant, size, class: className, type = 'button', disabled, ...rest }) {
  const tip = title || label || '';
  return html`<button
    type=${type}
    class=${cls('icon-btn', ICON_VARIANTS[variant], size === 'sm' && 'sm', className)}
    title=${tip}
    aria-label=${label || tip}
    disabled=${disabled}
    ...${rest}
  >
    <${Icon} name=${icon} size=${size === 'sm' ? 14 : 16} />
  </button>`;
}

// 弹窗叠弹窗（如角色表上再开灯箱）时只锁一次背景滚动，全关完再恢复
let modalLockCount = 0;
let modalSavedOverflow = '';
function lockBodyScroll() {
  if (typeof document === 'undefined') return;
  if (modalLockCount === 0) {
    modalSavedOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  modalLockCount += 1;
}
function unlockBodyScroll() {
  if (typeof document === 'undefined' || modalLockCount === 0) return;
  modalLockCount -= 1;
  if (modalLockCount === 0) document.body.style.overflow = modalSavedOverflow;
}

/**
 * 统一弹窗：右上角 ×，点遮罩 / Esc 关闭；忙的时候传 closeDisabled。
 * placement: 'center'（默认居中，窄屏自动变底部抽屉）| 'bottom'（任何屏宽都用底部抽屉）| 'full'（占满全屏）。
 * 底部抽屉支持按住顶部把手向下拖关闭。
 */
export function Modal({ open, title, tag, onClose, children, footer, footerClass, width = 'normal', placement = 'center', class: className, closeDisabled = false, maskClose = true }) {
  const dragCloseRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    lockBodyScroll();
    const onKey = (e) => {
      if (e.key !== 'Escape' || closeDisabled) return;
      e.stopPropagation();
      onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unlockBodyScroll();
      window.removeEventListener('keydown', onKey);
    };
  }, [open, closeDisabled, onClose]);

  if (!open) return null;

  const onGrabDown = (e) => {
    if (closeDisabled || !maskClose || e.button !== 0) return;
    const startY = e.clientY;
    dragCloseRef.current = { startY };
    const move = (ev) => {
      if (!dragCloseRef.current) return;
      const dy = ev.clientY - startY;
      if (dy > 90) {
        dragCloseRef.current = null;
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        onClose?.();
      }
    };
    const up = () => {
      dragCloseRef.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
  };

  return html`<div
    class=${cls('modal-mask', placement !== 'center' && `mask-${placement}`)}
    onClick=${(e) => e.target === e.currentTarget && maskClose && !closeDisabled && onClose?.()}
  >
    <div class=${cls('modal', width === 'wide' && 'wide', placement !== 'center' && `placement-${placement}`, className)} role="dialog" aria-modal="true">
      <div class="modal-grab" onPointerDown=${onGrabDown} aria-hidden="true"><span></span></div>
      <header>
        <span class="modal-title">${title}</span>
        ${tag ? html`<span class="tag">${tag}</span>` : null}
        <div class="spacer"></div>
        <${IconButton} icon="x" label="关闭" variant="ghost" class="modal-close" disabled=${closeDisabled} onClick=${onClose} />
      </header>
      <div class="body">${children}</div>
      ${footer ? html`<footer class=${footerClass || ''}>${footer}</footer>` : null}
    </div>
  </div>`;
}

/** 通用底部导航栏：items = [{ key, icon, label, badge?, badgeKind?: 'warn', primary? }] */
export function BottomNav({ items = [], value, onChange, class: className }) {
  return html`<nav class=${cls('bottom-nav', className)}>
    ${items.map((it) => {
      const on = it.key === value;
      return html`<button
        type="button"
        key=${it.key}
        class=${cls('bn-item', on && 'on', it.primary && 'primary')}
        aria-current=${on ? 'page' : undefined}
        onClick=${() => onChange?.(it.key)}
      >
        <span class="bn-icon">
          <${Icon} name=${it.icon} size=${20} />
          ${it.badge !== undefined && it.badge !== null && it.badge !== ''
            ? html`<span class=${cls('bn-badge', it.badgeKind === 'warn' && 'warn')}>${it.badge}</span>`
            : null}
        </span>
        <span class="bn-label">${it.label}</span>
      </button>`;
    })}
  </nav>`;
}

/** 通用分段选择器：options = [{ value, label, icon?, disabled? }] 或字符串数组 */
export function Segmented({ value, options = [], onChange, size, class: className }) {
  return html`<div class=${cls('seg', size === 'sm' && 'sm', className)} role="tablist">
    ${(options || []).map((opt) => {
      const o = opt && typeof opt === 'object' ? opt : { value: opt, label: String(opt) };
      const on = o.value === value;
      return html`<button
        type="button"
        key=${String(o.value)}
        role="tab"
        aria-selected=${on}
        class=${cls('seg-item', on && 'on')}
        disabled=${Boolean(o.disabled)}
        title=${o.label}
        onClick=${() => !o.disabled && onChange?.(o.value)}
      >
        ${o.icon ? html`<${Icon} name=${o.icon} size=${14} />` : null}
        <span class="seg-text">${o.label}</span>
      </button>`;
    })}
  </div>`;
}

/** 设置页分区：标题 + 可选标签 + 内容 */
export function PanelBox({ title, tag, tagKind, children }) {
  return html`<section class="panel-box">
    <header>
      <span>${title}</span>
      ${tag ? html`<span class=${cls('tag', tagKind)}>${tag}</span>` : null}
    </header>
    <div class="body">${children}</div>
  </section>`;
}

/** 面板标题栏：标题 + 可选计数 + 右侧操作 */
export function PanelHead({ title, count, class: className, children }) {
  return html`<div class=${cls('panel-head', className)}>
    <span class="panel-head-title">${title}</span>
    ${count !== undefined && count !== null ? html`<span class="panel-head-count">${count}</span>` : null}
    <div class="spacer"></div>
    ${children}
  </div>`;
}

/** 原生 details 折叠块，样式统一 */
export function Fold({ summary, class: className, children }) {
  return html`<details class=${cls('fold', className)}>
    <summary>${summary}</summary>
    <div class="fold-body">${children}</div>
  </details>`;
}

/** 工作流参数友好名：页面不直接暴露 {{英文键}} */
export const PARAM_LABELS = {
  lora_data: 'LoRA 组合',
  strength: '参考强度',
  fidelity: '参考保真度',
  mode: '参考模式',
  style_share: '风格占比',
  character_strength: '角色强度',
  style_strength: '风格强度',
  prompt: '提示词',
  width: '宽度',
  height: '高度',
  seed: '随机种子',
  image: '参考图',
  enable_snapref: '启用人物参考',
  reference_1: '角色参考图',
};

export function paramLabel(name) {
  if (PARAM_LABELS[name]) return PARAM_LABELS[name];
  const ref = /^reference_(\d+)$/.exec(name);
  if (ref) return `参考图 ${ref[1]}`;
  return name;
}

/** 字段标签旁的问号提示：悬停 / 聚焦时显示 antd 风格的小气泡 */
export function HelpTip({ text, label = '字段说明' }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const triggerRef = useRef(null);
  const bubbleRef = useRef(null);

  useEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const place = () => {
      const trigger = triggerRef.current;
      const bubble = bubbleRef.current;
      if (!trigger || !bubble) return;
      const r = trigger.getBoundingClientRect();
      const bw = bubble.offsetWidth;
      const bh = bubble.offsetHeight;
      const gap = 8;
      const above = r.top >= bh + gap + 6;
      const cx = r.left + r.width / 2;
      const left = Math.max(8, Math.min(window.innerWidth - bw - 8, cx - bw / 2));
      const top = above ? r.top - bh - gap : r.bottom + gap;
      setPos({
        left,
        top,
        placement: above ? 'top' : 'bottom',
        arrow: Math.max(10, Math.min(bw - 10, cx - left)),
      });
    };
    place();
    const hide = () => setOpen(false);
    const onDocDown = (e) => {
      if (triggerRef.current?.contains(e.target) || bubbleRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    window.addEventListener('resize', hide);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('pointerdown', onDocDown, true);
    return () => {
      window.removeEventListener('resize', hide);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('pointerdown', onDocDown, true);
    };
  }, [open, text]);

  return html`<span class="help-tip-wrap">
    <button
      type="button"
      ref=${triggerRef}
      class="help-tip"
      aria-label=${label}
      onPointerEnter=${(e) => { if (e.pointerType === 'mouse') setOpen(true); }}
      onPointerLeave=${(e) => { if (e.pointerType === 'mouse') setOpen(false); }}
      onFocus=${() => setOpen(true)}
      onBlur=${() => setOpen(false)}
      onClick=${(e) => { e.preventDefault(); e.stopPropagation(); setOpen((v) => !v); }}
      onKeyDown=${(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
    >
      <${Icon} name="help" size=${13} />
    </button>
    ${open
      ? html`<span
          class="tooltip-bubble"
          role="tooltip"
          ref=${bubbleRef}
          data-placement=${pos?.placement || 'top'}
          style=${pos
            ? `left:${pos.left}px;top:${pos.top}px;--tip-arrow:${pos.arrow}px`
            : 'left:0;top:0;visibility:hidden'}
        >${text}</span>`
      : null}
  </span>`;
}

/** 统一表单字段：label + 控件 + 可选说明 / 原始 key */
export function FormField({ label, hint, tooltip, keyName, class: className, children }) {
  return html`<div class=${cls('field', className)}>
    <div class="field-label">
      <span>${label}</span>
      ${keyName && keyName !== label ? html`<span class="param-key">${keyName}</span>` : null}
      ${tooltip ? html`<${HelpTip} text=${tooltip} />` : null}
    </div>
    ${children}
    ${hint ? html`<span class="hint">${hint}</span>` : null}
  </div>`;
}

/** 统一下拉框：自定义面板 + 可选搜索 + 悬停出现的小清空按钮（不用原生 select） */
export function Select({
  value,
  options = [],
  onChange,
  placeholder = '请选择',
  clearable = false,
  disabled = false,
  size,
  class: className,
  title,
  searchThreshold = 8,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [pos, setPos] = useState(null);
  const wrapRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);

  const opts = (options || []).map((option) => {
    if (option && typeof option === 'object') {
      const raw = option.value;
      return { raw, key: String(raw ?? ''), label: String(option.label ?? raw ?? '') };
    }
    return { raw: option, key: String(option ?? ''), label: String(option ?? '') };
  });
  const currentKey = value === undefined || value === null ? '' : String(value);
  const selected = opts.find((o) => o.key === currentKey) || null;
  const hasValue = value !== undefined && value !== null && String(value) !== '';
  const needle = query.trim().toLowerCase();
  const filtered = needle ? opts.filter((o) => o.label.toLowerCase().includes(needle)) : opts;
  const withSearch = opts.length >= searchThreshold;

  const recalc = () => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    // 窄屏触发框很窄时给下拉面板一个可读的最小宽度，避免选项全被截成省略号
    const minMenuW = window.innerWidth < 768 ? Math.min(220, window.innerWidth - 16) : 140;
    const width = Math.min(Math.max(r.width, minMenuW), window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    const spaceBelow = window.innerHeight - r.bottom - 8;
    const spaceAbove = r.top - 8;
    const up = spaceBelow < 220 && spaceAbove > spaceBelow;
    setPos({
      left,
      width,
      top: up ? null : r.bottom + 4,
      bottom: up ? window.innerHeight - r.top + 4 : null,
      maxHeight: Math.max(120, Math.min(280, up ? spaceAbove : spaceBelow)),
    });
  };

  useEffect(() => {
    if (!open) return;
    setQuery('');
    recalc();
    const onDocDown = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    const onResize = () => recalc();
    const onScroll = (e) => {
      if (menuRef.current?.contains(e.target)) return;
      recalc();
    };
    window.addEventListener('pointerdown', onDocDown);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('pointerdown', onDocDown);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  const onTriggerKey = (e) => {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setOpen(true);
    }
  };

  return html`<div
    class=${cls('select-wrap', size === 'sm' && 'sm', clearable && hasValue && 'has-clear', disabled && 'disabled', className)}
    ref=${wrapRef}
  >
    <button
      type="button"
      ref=${triggerRef}
      class=${cls('select-trigger', open && 'open')}
      disabled=${disabled}
      title=${title || (selected ? selected.label : placeholder)}
      aria-haspopup="listbox"
      aria-expanded=${open}
      onClick=${() => !disabled && setOpen((v) => !v)}
      onKeyDown=${onTriggerKey}
    >
      <span class=${cls('select-value', !selected && 'placeholder')}>${selected ? selected.label : placeholder}</span>
      <${Icon} name="chevron-down" size=${14} class="select-arrow" />
    </button>
    ${clearable && hasValue && !disabled
      ? html`<button
          type="button"
          class="select-clear"
          title="清空"
          aria-label="清空"
          onClick=${(e) => {
            e.stopPropagation();
            setOpen(false);
            onChange?.(undefined);
          }}
        ><${Icon} name="x" size=${12} /></button>`
      : null}
    ${open && pos
      ? html`<div
          class="select-menu"
          ref=${menuRef}
          role="listbox"
          style=${`left:${pos.left}px;width:${pos.width}px;${pos.top != null ? `top:${pos.top}px;` : `bottom:${pos.bottom}px;`}max-height:${pos.maxHeight}px`}
        >
          ${withSearch
            ? html`<div class="select-search-wrap">
                <input
                  class="select-search"
                  value=${query}
                  placeholder="搜索…"
                  onInput=${(e) => setQuery(e.currentTarget.value)}
                  onKeyDown=${(e) => {
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      setOpen(false);
                      triggerRef.current?.focus();
                    }
                  }}
                />
              </div>`
            : null}
          <div class="select-options">
            ${filtered.length
              ? filtered.map((o) => {
                  const on = Boolean(selected && o.key === selected.key);
                  return html`<button
                    type="button"
                    class=${cls('select-option', on && 'on')}
                    key=${o.key}
                    role="option"
                    aria-selected=${on}
                    onClick=${() => {
                      setOpen(false);
                      onChange?.(o.raw);
                    }}
                  >
                    <span class="select-option-label">${o.label}</span>
                    ${on ? html`<${Icon} name="check" size=${14} />` : null}
                  </button>`;
                })
              : html`<div class="select-empty">没有匹配项</div>`}
          </div>
        </div>`
      : null}
  </div>`;
}

/** 由工作流占位符生成的一个参数输入框（全局设置 / 项目设置共用） */
export function ParamField({ param, value, placeholder, onChange }) {
  const label = paramLabel(param.name);
  return html`<${FormField}
    label=${label}
    keyName=${label !== param.name ? param.name : ''}
    class="param-field"
  >
    <input
      class="input"
      type=${param.type === 'number' ? 'number' : 'text'}
      value=${value ?? ''}
      placeholder=${placeholder ?? (param.hasDefault ? `默认：${param.defaultValue}` : '没有默认值，必填')}
      onInput=${(e) => {
        const raw = e.currentTarget.value;
        if (raw === '') return onChange(undefined);
        if (param.type === 'number') return onChange(Number(raw));
        if (param.type === 'boolean') return onChange(raw === 'true');
        return onChange(raw);
      }}
    />
  </${FormField}>`;
}
