// 项目设置：新建页默认值 + 项目级工作流参数（留空 = 跟随全局）。
// 参数列表同样由工作流占位符生成，代码不认识具体名字。

import { html, Fragment, api, apiPut, useState, useEffect, toast } from '../lib.mjs';
import { pageField, optionsOf } from '../../config/manga.mjs';
import { isSnaprefAutoParam } from '../../core/references.mjs';
import { Button, FormField, Modal, PanelBox, ParamField, Select } from './ui.mjs';

const AUTO = ['prompt', 'width', 'height', 'seed', 'image'];

export default function ProjectSettings({ slug, open, onClose, onSaved, onOpenGlobal }) {
  const STYLES = optionsOf(pageField('style'));
  const [form, setForm] = useState(null);
  const [globalParams, setGlobalParams] = useState({});
  const [params, setParams] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !slug) return;
    Promise.all([api(`/api/projects/${slug}`), api('/api/config')])
      .then(async ([p, cfg]) => {
        setGlobalParams(cfg.params || {});
        setForm({
          name: p.name,
          style: (p.defaults || {}).style || 'mono',
          vertical: (p.defaults || {}).vertical !== false,
          canvas: p.canvas || [768, 1280],
          useRefs: p.useRefs !== false,
          params: { ...(p.params || {}) },
        });
        const names = [cfg.workflow?.name, cfg.snapref?.name].filter(Boolean);
        const all = [];
        const seen = new Set();
        for (const name of [...new Set(names)]) {
          const wf = await api(`/api/workflows/${encodeURIComponent(name)}`);
          for (const p of wf.params || []) {
            if (seen.has(p.name)) continue;
            seen.add(p.name);
            all.push(p);
          }
        }
        setParams(all.filter((x) => !AUTO.includes(x.name) && !isSnaprefAutoParam(x.name)));
      })
      .catch((err) => toast(err.message, 'bad'));
  }, [open, slug]);

  if (!open || !form) return null;

  const setParam = (name, value) =>
    setForm((prev) => {
      const next = { ...prev, params: { ...prev.params } };
      if (value === undefined) delete next.params[name];
      else next.params[name] = value;
      return next;
    });

  async function save() {
    setBusy(true);
    try {
      const saved = await apiPut(`/api/projects/${slug}`, {
        name: form.name,
        canvas: form.canvas,
        defaults: { style: form.style, vertical: form.vertical },
        useRefs: Boolean(form.useRefs),
        params: form.params,
      });
      onSaved?.(saved);
      toast('已保存');
      onClose?.();
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  return html`<${Modal}
    open=${open}
    title="项目设置"
    onClose=${onClose}
    width="wide"
    closeDisabled=${busy}
    footer=${html`<${Fragment}>
      <${Button} variant="ghost" disabled=${busy} onClick=${onClose}>取消</${Button}>
      <${Button} variant="primary" disabled=${busy} onClick=${save}>${busy ? '保存中…' : '保存'}</${Button}>
    </${Fragment}>`}
  >
    <${PanelBox} title="项目信息">
      <${FormField} label="项目名">
        <input class="input" value=${form.name} onInput=${(e) => setForm({ ...form, name: e.currentTarget.value })} />
      </${FormField}>

      <div class="row2">
        <${FormField} label="默认画风">
          <${Select}
            value=${form.style}
            options=${STYLES.map((option) => ({ value: option.value, label: option.label }))}
            onChange=${(v) => setForm({ ...form, style: v || 'mono' })}
          />
        </${FormField}>
        <${FormField} label="默认文字排版">
          <div class="row">
            <button class=${`chip ${form.vertical ? 'on' : 'ghost'}`} onClick=${() => setForm({ ...form, vertical: true })}>全部竖排</button>
            <button class=${`chip ${form.vertical ? 'ghost' : 'on'}`} onClick=${() => setForm({ ...form, vertical: false })}>全部横排</button>
          </div>
        </${FormField}>
      </div>

      <div class="row2">
        <${FormField} label="画布宽">
          <input class="input" type="number" step="16" value=${form.canvas[0]} onInput=${(e) => setForm({ ...form, canvas: [Number(e.currentTarget.value) || 768, form.canvas[1]] })} />
        </${FormField}>
        <${FormField} label="画布高">
          <input class="input" type="number" step="16" value=${form.canvas[1]} onInput=${(e) => setForm({ ...form, canvas: [form.canvas[0], Number(e.currentTarget.value) || 1280] })} />
        </${FormField}>
      </div>
      <span class="hint">只影响之后新建的页面，已有页面尺寸不变；宽高取 16 的倍数。</span>

      <label class="chk" title="需要先配置 SnapRef 工作流">
        <input
          type="checkbox"
          checked=${form.useRefs}
          onChange=${(e) => setForm({ ...form, useRefs: e.currentTarget.checked })}
        />
        使用人物参考：渲染时自动带上角色 / 变种参考图
      </label>
    </${PanelBox}>

    <${PanelBox} title="模型设置" tag="留空 = 跟随全局">
      <span class="hint">参数由当前生图 / SnapRef 工作流自动列出。</span>
      ${params.length
        ? html`<div class="param-grid">
            ${params.map((p) => {
              const own = form.params[p.name];
              const fallback = globalParams[p.name] ?? (p.hasDefault ? p.defaultValue : '');
              return html`<${ParamField}
                key=${p.name}
                param=${p}
                value=${own !== undefined ? own : ''}
                placeholder=${fallback === '' || fallback === undefined ? '未设置' : `全局：${fallback}`}
                onChange=${(v) => setParam(p.name, v)}
              />`;
            })}
          </div>`
        : html`<span class="hint">当前工作流没有可填参数。</span>`}

      <div class="divider"></div>
      <div class="row">
        <span class="hint">工作流本身是全局的，这里只覆盖参数值。</span>
        <div class="spacer"></div>
        <${Button} variant="ghost" icon="settings" onClick=${onOpenGlobal}>打开全局设置</${Button}>
      </div>
    </${PanelBox}>
  </${Modal}>`;
}
