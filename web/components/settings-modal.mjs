// 全局设置弹窗：ComfyUI + 工作流 + **由占位符生成**的参数表单。
// 代码不认识 steps/cfg/lora 这些名字——工作流里有什么占位符，就渲染什么输入框。

import { html, Fragment, api, apiPut, useState, useEffect, toast } from '../lib.mjs';
import { isSnaprefAutoParam } from '../../core/references.mjs';
import { Button, Fold, FormField, Modal, PanelBox, ParamField, Select, paramLabel } from './ui.mjs';

/** 这几个永远由代码填，不进表单 */
const AUTO = ['prompt', 'width', 'height', 'seed', 'image'];

/** 修图工作流只认这三个占位符：参考图 + 指令 + 种子（种子写死会让连续修图发糊） */
const EDIT_NEEDS = ['prompt', 'image', 'seed'];
const SNAPREF_NEEDS = ['prompt', 'width', 'height', 'enable_snapref', 'reference_1'];

function ParamChips({ params }) {
  return html`<div class="row wrap">
    ${params.map((p) => html`<span class="chip ghost" key=${p.name} title=${p.name}>${paramLabel(p.name)}</span>`)}
  </div>`;
}

export default function SettingsModal({ open, config, onClose, onSaved }) {
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState(null);
  const [workflows, setWorkflows] = useState([]);
  const [wf, setWf] = useState({ raw: '', params: [], ok: false, missing: [] });
  const [wfEdit, setWfEdit] = useState({ params: [], missing: [] });
  const [wfSnapref, setWfSnapref] = useState({ params: [], missing: [] });

  useEffect(() => {
    if (!open || !config) return;
    setForm(JSON.parse(JSON.stringify(config)));
    setStatus(null);
  }, [open, config]);

  useEffect(() => {
    if (!open) return;
    api('/api/workflows')
      .then((data) => setWorkflows(data.workflows || []))
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const name = form?.workflow?.name;
    if (!name) {
      setWf({ raw: '', params: [], ok: false, missing: [] });
      return;
    }
    api(`/api/workflows/${encodeURIComponent(name)}`)
      .then((data) => {
        const params = data.params || [];
        setWf({ raw: data.raw || '', params, ok: Boolean(data.ok), missing: data.missing || [] });
        setForm((prev) => {
          if (!prev) return prev;
          const next = { ...prev, params: { ...(prev.params || {}) } };
          for (const p of params) {
            if (p.hasDefault && next.params[p.name] === undefined) next.params[p.name] = p.defaultValue;
          }
          return next;
        });
      })
      .catch(() => setWf({ raw: '', params: [], ok: false, missing: [] }));
  }, [open, form?.workflow?.name]);

  // 修图工作流：只检查 {{prompt}} 和 {{image}}，参数表单不跟它走
  useEffect(() => {
    if (!open) return;
    const name = form?.edit?.name;
    if (!name) {
      setWfEdit({ params: [], missing: [] });
      return;
    }
    api(`/api/workflows/${encodeURIComponent(name)}`)
      .then((data) => {
        const names = new Set((data.params || []).map((p) => p.name));
        setWfEdit({ params: data.params || [], missing: EDIT_NEEDS.filter((key) => !names.has(key)) });
      })
      .catch(() => setWfEdit({ params: [], missing: EDIT_NEEDS, error: '读不到这个工作流' }));
  }, [open, form?.edit?.name]);

  // 人物参考（SnapRef）工作流：可选；配了就检查自动占位符
  useEffect(() => {
    if (!open) return;
    const name = form?.snapref?.name;
    if (!name) {
      setWfSnapref({ params: [], missing: [] });
      return;
    }
    api(`/api/workflows/${encodeURIComponent(name)}`)
      .then((data) => {
        const names = new Set((data.params || []).map((p) => p.name));
        setWfSnapref({ params: data.params || [], missing: SNAPREF_NEEDS.filter((key) => !names.has(key)) });
      })
      .catch(() => setWfSnapref({ params: [], missing: ['读不到这个工作流'] }));
  }, [open, form?.snapref?.name]);

  if (!open || !form) return null;

  const patchComfy = (patch) => setForm({ ...form, comfy: { ...form.comfy, ...patch } });
  const setParam = (name, value) =>
    setForm((prev) => {
      const next = { ...prev, params: { ...prev.params } };
      if (value === undefined) delete next.params[name];
      else next.params[name] = value;
      return next;
    });

  const seenParam = new Set();
  const allParams = [];
  for (const p of [...(wf.params || []), ...(wfSnapref.params || [])]) {
    if (seenParam.has(p.name)) continue;
    seenParam.add(p.name);
    allParams.push(p);
  }
  const editable = allParams.filter((p) => !AUTO.includes(p.name) && !isSnaprefAutoParam(p.name));
  const autoParams = allParams.filter((p) => AUTO.includes(p.name) || isSnaprefAutoParam(p.name));
  const valueOf = (p) => (form.params && form.params[p.name] !== undefined ? form.params[p.name] : '');
  const workflowOptions = workflows.map((w) => ({ value: w.name, label: `${w.name}${w.ok ? '' : ' · 缺占位符'}` }));

  async function testComfy() {
    setBusy('comfy');
    setStatus(null);
    try {
      const res = await api('/api/comfy/models');
      setStatus(res.ok ? { ok: true, message: '连接正常' } : { ok: false, message: res.message || '连不上' });
    } catch (err) {
      setStatus({ ok: false, message: err.message });
    } finally {
      setBusy('');
    }
  }

  async function save() {
    setBusy('save');
    try {
      const saved = await apiPut('/api/config', {
        comfy: form.comfy,
        workflow: form.workflow,
        snapref: form.snapref || { name: '' },
        edit: form.edit,
        params: form.params || {},
      });
      onSaved?.(saved);
      toast('已保存');
      onClose?.();
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      setBusy('');
    }
  }

  async function saveWorkflow() {
    setBusy('wf');
    try {
      const res = await apiPut(`/api/workflows/${encodeURIComponent(form.workflow.name || 'default.json')}`, { raw: wf.raw });
      setForm({ ...form, workflow: { ...form.workflow, name: res.name } });
      const savedCfg = await apiPut('/api/config', { workflow: { name: res.name } });
      onSaved?.(savedCfg);
      toast(`已保存 ${res.name}（${res.params?.length || 0} 个占位符）`);
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      setBusy('');
    }
  }

  return html`<${Modal}
    open=${open}
    title="设置"
    onClose=${onClose}
    width="wide"
    closeDisabled=${busy === 'save'}
    footer=${html`<${Fragment}>
      <span class="modal-foot-note" title=${config?.archive || ''}>存档：${config?.archive || ''}</span>
      <div class="spacer"></div>
      <${Button} variant="ghost" disabled=${busy === 'save'} onClick=${onClose}>取消</${Button}>
      <${Button} variant="primary" disabled=${busy === 'save'} onClick=${save}>${busy === 'save' ? '保存中…' : '保存'}</${Button}>
    </${Fragment}>`}
  >
    <${PanelBox} title="ComfyUI 连接">
      <div class="row2">
        <${FormField} label="服务地址">
          <input class="input" value=${form.comfy.url} placeholder="http://127.0.0.1:8188" onInput=${(e) => patchComfy({ url: e.currentTarget.value })} />
        </${FormField}>
        <${FormField} label="单张超时 · 毫秒">
          <input class="input" type="number" value=${form.comfy.timeoutMs} onInput=${(e) => patchComfy({ timeoutMs: Number(e.currentTarget.value) || 180000 })} />
        </${FormField}>
      </div>
      <div class="row">
        <${Button} icon="refresh" disabled=${busy === 'comfy'} onClick=${testComfy}>${busy === 'comfy' ? '测试中…' : '测试连接'}</${Button}>
        ${status ? html`<div class="status ${status.ok ? 'ok' : 'bad'}">${status.ok ? '连接正常' : `连不上：${status.message}`}</div>` : null}
      </div>
    </${PanelBox}>

    <${PanelBox} title="生图工作流" tag=${form.workflow.name || '未设置'} tagKind=${form.workflow.name ? '' : 'bad'}>
      <${Select}
        value=${form.workflow.name || ''}
        options=${[{ value: '', label: '未选择' }, ...workflowOptions]}
        onChange=${(v) => setForm({ ...form, workflow: { ...form.workflow, name: v || '' } })}
      />
      ${wf.missing?.length ? html`<div class="status bad">缺少占位符：${wf.missing.join('、')}</div>` : null}
      ${(wf.params || []).length
        ? html`<${Fold} summary=${`查看 ${wf.params.length} 个占位符`}>
            <${ParamChips} params=${wf.params} />
          </${Fold}>`
        : html`<span class="hint">还没有占位符。</span>`}
      <${Fold} class="json-edit" summary="查看 / 替换工作流 JSON">
        <span class="hint">一般由 Agent 修改；要暴露的参数写成 {{名字:默认值}}。</span>
        <textarea
          class="textarea workflow-json"
          value=${wf.raw}
          placeholder="粘贴 ComfyUI「导出 (API)」的 JSON"
          onInput=${(e) => setWf({ ...wf, raw: e.currentTarget.value })}
        ></textarea>
        <div class="row">
          <div class="spacer"></div>
          <${Button} size="sm" icon="check" disabled=${busy === 'wf'} onClick=${saveWorkflow}>${busy === 'wf' ? '保存中…' : '保存工作流'}</${Button}>
        </div>
      </${Fold}>
    </${PanelBox}>

    <${PanelBox} title="人物参考工作流" tag=${form.snapref?.name || '未配置'}>
      <${Select}
        value=${form.snapref?.name || ''}
        options=${[{ value: '', label: '不使用人物参考' }, ...workflowOptions]}
        onChange=${(v) => setForm({ ...form, snapref: { ...(form.snapref || {}), name: v || '' } })}
      />
      ${wfSnapref.missing?.length
        ? html`<div class="status bad">缺少占位符：${wfSnapref.missing.join('、')}</div>`
        : null}
      ${(wfSnapref.params || []).length
        ? html`<${Fold} summary=${`查看 ${wfSnapref.params.length} 个占位符`}>
            <${ParamChips} params=${wfSnapref.params} />
          </${Fold}>`
        : null}
      <span class="hint">
        有角色参考图的页面会自动切到这份工作流；需要 SnapRefMoss 节点和 snapref_moss_v4 适配器。
        <a href="https://hf-mirror.com/0ppxnhximxr/SnapRef-Moss-v4" target="_blank" rel="noreferrer">安装说明</a>
      </span>
    </${PanelBox}>

    <${PanelBox} title="修图工作流" tag=${form.edit?.name || '未启用'}>
      <${Select}
        value=${form.edit?.name || ''}
        options=${[{ value: '', label: '不用修图' }, ...workflows.map((w) => ({ value: w.name, label: w.name }))]}
        onChange=${(v) => setForm({ ...form, edit: { ...(form.edit || {}), name: v || '' } })}
      />
      ${wfEdit.missing?.length
        ? html`<div class="status bad">
            缺少占位符：${wfEdit.missing.join('、')}。需要 LoadImage 的 image、提示词节点的 prompt、KSampler 的 seed。
          </div>`
        : null}
      ${(wfEdit.params || []).length
        ? html`<${Fold} summary=${`查看 ${wfEdit.params.length} 个占位符`}>
            <${ParamChips} params=${wfEdit.params} />
          </${Fold}>`
        : null}
      <span class="hint">修图拿当前版本当参考图，结果存成新版本；尺寸、步数、模型按工作流本身。</span>
    </${PanelBox}>

    <${PanelBox} title="工作流参数">
      ${editable.length
        ? html`<div class="param-grid">
            ${editable.map((p) => html`<${ParamField}
              key=${p.name}
              param=${p}
              value=${valueOf(p)}
              onChange=${(v) => setParam(p.name, v)}
            />`)}
          </div>`
        : html`<span class="hint">${form.workflow.name ? '这个工作流没有需要填的参数。' : '先选工作流。'}</span>`}
      ${autoParams.length
        ? html`<${Fold} class="auto-fold" summary=${`已自动填充 ${autoParams.length} 项`}>
            <span class="hint">由代码在出图时自动填入，不需要手填。</span>
            <${ParamChips} params=${autoParams} />
          </${Fold}>`
        : null}
    </${PanelBox}>
  </${Modal}>`;
}
