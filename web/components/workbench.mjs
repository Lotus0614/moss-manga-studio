// 左侧工作台：提示词 / 历史 / 变更 三个页签。只负责展示，数据由编辑器传入。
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

export function HistoryPanel({ versions, current, onPick }) {
  const list = [...versions].reverse();
  const activeId = current || list[0]?.id;
  if (!list.length) return html`<div class="hint">这一页还没有生成过图片。点右上角「生成」。</div>`;
  return html`<div class="history-strip">
    ${list.map((v) => {
      const on = v.id === activeId;
      return html`<div
        class=${cls('version', on && 'on')}
        key=${v.id}
        title=${on ? `当前采用 ${v.id}` : `点一下用这版（${v.id}${v.kind === 'edit' ? '，修图版' : ''}）`}
        onClick=${() => onPick(v.id)}
      >
        ${v.kind === 'edit'
          ? html`<span class="kind-badge" title=${`基于 ${v.base || '?'}：${v.editPrompt || ''}`}>编辑</span>`
          : null}
        <img src=${v.image} alt="" loading="lazy" title=${v.kind === 'edit' ? `修图版：${v.editPrompt || ''}` : '渲染版'} onClick=${() => onPick(v.id)} />
        <div class="vmeta">
          <b>${v.id}</b>${formatTime(v.at).slice(5)}
        </div>
      </div>`;
    })}
  </div>`;
}

export function ChangesPanel({ changes, onReload, onAck }) {
  if (!changes) return html`<div class="hint">读取中… <button class="btn sm ghost" onClick=${onReload}>刷新</button></div>`;
  if (!changes.pages.length) {
    return html`<div class="row">
      <span class="hint">${changes.since ? `自 ${formatTime(changes.since)} 以来没有改动。` : '还没有改动。'}</span>
      <div class="spacer"></div>
      <button class="btn sm ghost" onClick=${onReload}>刷新</button>
    </div>`;
  }
  return html`<div class="col" style="gap:8px">
    <div class="row">
      <span class="mono small muted">${changes.since ? `自 ${formatTime(changes.since)} 以来` : '全部改动'}${changes.to ? ` · 最新 ${formatTime(changes.to)}` : ''}</span>
      <div class="spacer"></div>
      <button class="btn sm ghost" onClick=${onReload}>刷新</button>
      <button class="btn sm" onClick=${onAck}>确认已查看</button>
    </div>
    ${changes.pages.map(
      (group) => html`<div class="col" style="gap:2px">
        <span class="mono small">第 ${group.index ?? '?'} 页 · ${group.title || group.page}</span>
        ${group.ops.map((op) => html`<div class="small" style="border-left:2px solid var(--line);padding-left:8px">${describe(op)}</div>`)}
      </div>`
    )}
  </div>`;
}

function describe(op) {
  if (op.op === 'create') return '新建页面';
  if (op.op === 'add') return `+ ${op.target} ${op.id} [${(op.bbox || []).join(',')}]${op.text ? `「${op.text}」` : ''}`;
  if (op.op === 'remove') return `- ${op.target} ${op.id}`;
  if (op.op === 'bbox') return `~ ${op.target} ${op.id} [${op.from.join(',')}] → [${op.to.join(',')}]`;
  if (op.op === 'text') return `~ 文字 ${op.id}「${op.from}」→「${op.to}」`;
  if (op.op === 'page') return `~ 页.${op.field}：${op.from ?? '（空）'} → ${op.to ?? '（空）'}`;
  return `~ ${op.target} ${op.id} ${op.field}`;
}
