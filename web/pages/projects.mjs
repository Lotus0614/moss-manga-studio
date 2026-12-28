// 项目列表页。

import { html, Fragment, api, apiDelete, apiPut, go, useState, useEffect, toast, formatTime } from '../lib.mjs';
import { pageField, optionsOf } from '../../config/manga.mjs';
import { Button, Icon, IconButton, Modal, Select } from '../components/ui.mjs';

const STYLES = optionsOf(pageField('style'));
const SORT_OPTIONS = [
  { value: 'newest', label: '最新在前' },
  { value: 'oldest', label: '最早在前' },
];
const timeOf = (p) => {
  const t = Date.parse(p.updatedAt || p.createdAt || '');
  return Number.isFinite(t) ? t : 0;
};
/** 卡片上的紧凑时间：同年只显示 MM-DD HH:mm，跨年才带年份 */
function shortTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  const date = d.getFullYear() === new Date().getFullYear()
    ? `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `${date} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function ProjectsPage() {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('newest');
  const [hideDiscarded, setHideDiscarded] = useState(true);
  const [defaultStyle, setDefaultStyle] = useState('mono');
  const [form, setForm] = useState({ name: '', width: 896, height: 1152, style: 'mono', withSamplePage: true, useRefs: true });
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const data = await api('/api/projects');
      setList(data.projects || []);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    load();
    api('/api/config')
      .then((cfg) => {
        const style = cfg?.defaults?.style || 'mono';
        setDefaultStyle(style);
        setForm((prev) => (prev.name ? prev : { ...prev, style }));
      })
      .catch(() => {});
  }, []);

  async function create() {
    setBusy(true);
    try {
      const project = await api('/api/projects', {
        method: 'POST',
        body: {
          name: form.name.trim() || '未命名项目',
          canvas: [form.width, form.height],
          defaults: { style: form.style },
          withSamplePage: form.withSamplePage,
          useRefs: form.useRefs,
        },
      });
      setCreating(false);
      setForm({ name: '', width: 896, height: 1152, style: defaultStyle, withSamplePage: true, useRefs: true });
      go(`/p/${project.slug}`);
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  async function remove(event, project) {
    event.stopPropagation();
    if (!confirm(`删除项目「${project.name}」？页面、历史版本与参考图会一起删掉。`)) return;
    try {
      await apiDelete(`/api/projects/${project.slug}`);
      toast('已删除');
      load();
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  async function toggleDiscard(event, project) {
    event.stopPropagation();
    const next = !project.discarded;
    try {
      const saved = await apiPut(`/api/projects/${project.slug}`, { discarded: next });
      setList((prev) =>
        (prev || []).map((p) => (p.slug === project.slug ? { ...p, discarded: Boolean(saved.discarded) } : p))
      );
      toast(next ? `已将「${project.name}」标记为废案` : `已取消「${project.name}」的废案标记`);
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  const all = list || [];
  const discardedCount = all.filter((p) => p.discarded).length;
  const needle = query.trim().toLowerCase();
  const visible = all
    .filter((p) => (hideDiscarded ? !p.discarded : true))
    .filter((p) => !needle || String(p.name || '').toLowerCase().includes(needle))
    .sort((a, b) => (sort === 'newest' ? timeOf(b) - timeOf(a) : timeOf(a) - timeOf(b)));

  return html`<div class="page-scroll">
    <div class="container">
      <div class="section-title">
        <h1>项目</h1>
        <span class="count">${list ? `${visible.length} 个${visible.length !== all.length ? ` / 共 ${all.length} 个` : ''}` : '…'}</span>
        <div class="spacer"></div>
        <${Button} variant="primary" icon="plus" onClick=${() => setCreating(true)}>新建项目</${Button}>
      </div>

      ${error ? html`<div class="banner warn"><span>${error}</span></div>` : null}

      ${all.length > 0
        ? html`<div class="project-toolbar">
            <input
              class="input project-search"
              type="search"
              value=${query}
              placeholder="按标题搜索项目…"
              aria-label="按标题搜索项目"
              onInput=${(e) => setQuery(e.currentTarget.value)}
            />
            <div class="spacer"></div>
            <label class="chk" title="勾选后项目列表不显示已标记为废案的项目">
              <input
                type="checkbox"
                checked=${hideDiscarded}
                onChange=${(e) => setHideDiscarded(e.currentTarget.checked)}
              />
              隐藏废案${discardedCount ? `（${discardedCount}）` : ''}
            </label>
            <div class="project-sort">
              <span class="project-sort-label">时间</span>
              <${Select}
                size="sm"
                value=${sort}
                options=${SORT_OPTIONS}
                onChange=${(v) => setSort(v === 'oldest' ? 'oldest' : 'newest')}
              />
            </div>
          </div>`
        : null}

      ${list === null
        ? html`<div class="empty-state">读取中…</div>`
        : all.length === 0
          ? html`<div class="empty-state"><b>还没有项目</b>新建一个，或者让你的 Agent 用 CLI 建。</div>`
          : visible.length === 0
            ? html`<div class="empty-state">
                <b>没有符合条件的项目</b>
                ${needle
                  ? '换个关键词试试，或清空搜索。'
                  : hideDiscarded && discardedCount
                    ? `有 ${discardedCount} 个废案已隐藏，取消勾选「隐藏废案」可查看。`
                    : '新建一个，或者让你的 Agent 用 CLI 建。'}
              </div>`
            : html`<div class="grid-projects">
                ${visible.map(
                  (p) => html`<div class=${`card${p.discarded ? ' discarded' : ''}`} key=${p.slug} onClick=${() => go(`/p/${p.slug}`)}>
                    <div class="cover">
                      ${p.cover ? html`<img src=${p.cover} alt="" loading="lazy" />` : html`<span class="empty">NO IMAGE</span>`}
                      ${p.covers && p.covers.length > 0
                        ? html`<div class="filmstrip">
                            ${p.covers.map((src) => html`<img src=${src} alt="" loading="lazy" />`)}
                          </div>`
                        : null}
                      ${p.discarded ? html`<span class="discarded-badge">废案</span>` : null}
                      <div class="card-actions">
                        <${IconButton}
                          icon=${p.discarded ? 'archive-restore' : 'archive'}
                          label=${p.discarded ? '取消废案标记' : '标记为废案'}
                          size="sm"
                          onClick=${(e) => toggleDiscard(e, p)}
                        />
                        <${IconButton}
                          icon="trash"
                          label="删除项目"
                          variant="danger"
                          size="sm"
                          onClick=${(e) => remove(e, p)}
                        />
                      </div>
                    </div>
                    <div class="meta">
                      <div class="name" title=${p.name}>${p.name}</div>
                      <span class="sub">${p.pages} 页 · ${p.images || 0} 张图</span>
                      ${p.updatedAt
                        ? html`<div class="time" title=${formatTime(p.updatedAt)}>更新 ${shortTime(p.updatedAt)}</div>`
                        : null}
                    </div>
                  </div>`
                )}
                <div class="card add" onClick=${() => setCreating(true)}>
                  <span class="add-inner"><${Icon} name="plus" size=${18} />新建项目</span>
                </div>
              </div>`}
    </div>

    <${Modal}
      open=${creating}
      title="新建项目"
      onClose=${() => setCreating(false)}
      closeDisabled=${busy}
      footer=${html`<${Fragment}>
        <${Button} variant="ghost" disabled=${busy} onClick=${() => setCreating(false)}>取消</${Button}>
        <${Button} variant="primary" disabled=${busy} onClick=${create}>${busy ? '创建中…' : '创建'}</${Button}>
      </${Fragment}>`}
    >
      <div class="field">
        <label>项目名</label>
        <input
          class="input"
          autofocus
          value=${form.name}
          placeholder="例如：雨中的便利店"
          onInput=${(e) => setForm({ ...form, name: e.currentTarget.value })}
          onKeyDown=${(e) => e.key === 'Enter' && create()}
        />
      </div>
      <div class="field">
        <label>默认画风</label>
        <${Select}
          value=${form.style}
          options=${STYLES.map((option) => ({ value: option.value, label: option.label }))}
          onChange=${(v) => setForm({ ...form, style: v || 'mono' })}
        />
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <div class="field">
          <label>画布宽（16 的倍数）</label>
          <input class="input" type="number" step="16" value=${form.width} onInput=${(e) => setForm({ ...form, width: Number(e.currentTarget.value) || 896 })} />
        </div>
        <div class="field">
          <label>画布高（16 的倍数）</label>
          <input class="input" type="number" step="16" value=${form.height} onInput=${(e) => setForm({ ...form, height: Number(e.currentTarget.value) || 1152 })} />
        </div>
      </div>
      <label class="chk">
        <input
          type="checkbox"
          checked=${form.withSamplePage}
          onChange=${(e) => setForm({ ...form, withSamplePage: e.currentTarget.checked })}
        />
        顺便生成一页示例排版
      </label>
      <label class="chk" title="渲染时自动带上角色/变种的参考图（需要 SnapRef 工作流）">
        <input
          type="checkbox"
          checked=${form.useRefs}
          onChange=${(e) => setForm({ ...form, useRefs: e.currentTarget.checked })}
        />
        提高人物一致性：使用人物参考（SnapRef，推荐；需要先安装 SnapRef 工作流，并在角色表里生成参考图）
      </label>
    </${Modal}>
  </div>`;
}
