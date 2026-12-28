// 左侧工作台：提示词 / 历史 两个页签。只负责展示，数据由编辑器传入。
// 版面是一条竖长的侧栏，所以这里一律竖排堆叠，不做左右分栏。

import { html, cls, formatTime, toast } from '../lib.mjs';
import { Button, Fold, Icon } from './ui.mjs';

function compiledSummary(compiled, page) {
  const doc = compiled?.doc || null;
  const items = doc?.items || [];
  const caption = String(doc?.summary?.caption || '');
  const first = caption.split(/\n{2,}/)[0] || '';
  const pageItems = page?.items || [];
  const panelCount = pageItems.length
    ? pageItems.filter((it) => it.type === 'panel').length
    : items.filter((it) => it.label === 'panel').length;
  const bubbleCount = pageItems.length
    ? pageItems.filter((it) => it.type === 'bubble').length
    : items.filter((it) => it.label === 'text' || it.text).length;
  const castKeys = new Set();
  if (Array.isArray(page?.cast)) {
    for (const entry of page.cast) {
      if (entry?.ref) castKeys.add(`${entry.ref}|${entry.variant || ''}`);
    }
  }
  if (pageItems.length) {
    for (const it of pageItems) {
      if (it.type === 'character' && it.ref && it.castAt !== 'item') castKeys.add(`${it.ref}|${it.variant || ''}`);
    }
  } else {
    for (const it of items) {
      if (it.label === 'character') castKeys.add(it.caption || '');
    }
  }
  const castCount = castKeys.size;
  const metrics = [];
  if (panelCount) metrics.push(`${panelCount} 个分镜`);
  if (bubbleCount) metrics.push(`${bubbleCount} 个气泡`);
  if (castCount) metrics.push(`${castCount} 个角色`);
  metrics.push(`${compiled?.stats?.items || 0} 项`);
  return { caption: first, metrics };
}

export function PromptPanel({ compiled, warnings, page }) {
  const summary = compiledSummary(compiled, page);
  const errors = warnings.filter((w) => w.level === 'error');
  const warns = warnings.filter((w) => w.level === 'warn');
  return html`<div class="col" style="gap:12px">
    <div class="row">
      <span class="small muted">编译结果</span>
      <div class="spacer"></div>
      <${Button}
        size="sm"
        variant="ghost"
        icon="copy"
        onClick=${() => {
          navigator.clipboard?.writeText(compiled?.json || '');
          toast('已复制');
        }}
      >复制 JSON</${Button}>
    </div>

    <div class="prompt-summary">
      <div class="prompt-metrics">
        ${summary.metrics.map((text) => html`<span class="prompt-metric" key=${text}>${text}</span>`)}
      </div>
      ${summary.caption
        ? html`<div class="prompt-summary-head">画面摘要</div>
            <div class="prompt-summary-text" title=${summary.caption}>${summary.caption}</div>`
        : html`<div class="hint">${compiled?.json ? '这一页还没有画面描述。' : '（编译失败）'}</div>`}
    </div>

    <${Fold}
      class="json-fold"
      summary=${html`<span>原始 JSON</span><span class="mono muted">${compiled?.stats?.items || 0} 项 · ${compiled?.stats?.bytes || 0} 字节</span>`}
    >
      <div class="prompt-box">${compiled?.json || '（编译失败）'}</div>
    </${Fold}>

    <div class="check-block">
      <div class="check-head">
        <span class="small muted">校验</span>
        <div class="spacer"></div>
        ${errors.length
          ? html`<span class="tag bad">${errors.length} 个错误</span>`
          : warns.length
            ? html`<span class="tag">${warns.length} 个提醒</span>`
            : html`<span class="check-ok"><${Icon} name="check" size=${14} />校验通过</span>`}
      </div>
      ${warnings.length
        ? html`<ul class="warn-list">
            ${warnings.map(
              (w) => html`<li class=${w.level} key=${`${w.code}:${w.message}`}>
                <span class="code">${w.code}</span>
                <span>${w.message}</span>
              </li>`
            )}
          </ul>`
        : null}
    </div>
  </div>`;
}

export function HistoryPanel({ versions, current, onPick, onApply, onDelete }) {
  const list = [...versions].reverse();
  const activeId = current || list[0]?.id;
  if (!list.length) return html`<div class="hint">这一页还没有生成过图片。点右上角「生成」。</div>`;
  return html`<div class="history-strip">
    ${list.map((v) => {
      const on = v.id === activeId;
      const canApply = Boolean(v.hasLayout);
      const kindLabel = v.kind === 'upload' ? '上传版' : v.kind === 'edit' ? (v.manual ? '涂鸦版' : '修图版') : '渲染版';
      const badge = v.kind === 'upload' ? '上传' : v.kind === 'edit' ? (v.manual ? '涂鸦' : '编辑') : '';
      const detail = v.kind === 'edit'
        ? `${v.manual ? '手动涂鸦直出' : '模型修图'}${v.base ? ` · 基于 ${v.base}` : ''}${v.editPrompt ? ` · ${v.editPrompt}` : ''}`
        : v.kind === 'upload'
          ? '手动上传的图片'
          : '生成版';
      return html`<div
        class=${cls('version', on && 'on')}
        key=${v.id}
        title=${on ? `当前采用 ${v.id}` : `点一下用这版（${v.id}，${kindLabel}）`}
        onClick=${() => onPick(v.id)}
      >
        ${badge ? html`<span class="kind-badge" title=${detail}>${badge}</span>` : null}
        <img src=${v.image} alt="" loading="lazy" title=${`${kindLabel}：${detail}`} onClick=${() => onPick(v.id)} />
        <div class="vmeta">
          <b>${v.id}</b>${formatTime(v.at).slice(5)}
        </div>
        <div class="version-actions">
          <button
            type="button"
            class="version-act"
            disabled=${!canApply}
            title=${canApply ? '把这一版的版面应用到当前页（只恢复框和文字，不改页面设置）' : '这个版本没有保存版面快照，不能应用'}
            onClick=${(e) => {
              e.stopPropagation();
              if (canApply) onApply?.(v.id);
            }}
          >应用</button>
          <button
            type="button"
            class="version-act danger"
            title="删除这个版本"
            aria-label="删除这个版本"
            onClick=${(e) => {
              e.stopPropagation();
              onDelete?.(v.id);
            }}
          ><${Icon} name="trash" size=${12} /></button>
        </div>
      </div>`;
    })}
  </div>`;
}


