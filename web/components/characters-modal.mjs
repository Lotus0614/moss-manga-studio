// 角色表：项目级人物设定 = 基础外貌 + 任意多个变种（服装 / 裸体 / 年龄阶段）+ 参考人设图。
// 独立入口，和「项目设置」分开；页面上的角色框只存 ref + variant，外貌从这里取。
// id 一律自动生成，不给手填——它只是存档里的键，用户看的是名字和备注。

import { html, Fragment, cls, api, apiPost, apiPut, useState, useEffect, toast } from '../lib.mjs';
import { Button, Icon, IconButton, Modal } from './ui.mjs';

function nextId(list, prefix) {
  const used = new Set(list.map((char) => char.id));
  let n = 1;
  while (used.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

const cleanId = (raw) =>
  String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '');

const PROMPT_TIP =
  '参考图生成用的自定义提示词，和 look 分开：留空使用默认四视图模板；填写后整段替换生成提示词（不拼接 look，不自动追加 completely nude）。变种已有基础参考图时仍会带基础图作参考。';

const mapProject = (project) =>
  (project.characters || []).map((char) => ({
    ...char,
    variants: (char.variants || []).map((variant) => ({ ...variant })),
  }));

const charKey = (char, index) => char?.id || `idx-${index}`;

function buildPayload(rows) {
  const cleaned = [];
  const seen = new Set();
  for (const char of rows) {
    const id = cleanId(char.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const entry = {
      id,
      name: String(char.name || '').trim() || id,
      look: String(char.look || '').trim(),
    };
    const note = String(char.note || '').trim();
    if (note) entry.note = note;
    const refPrompt = String(char.refPrompt || '').trim();
    if (refPrompt) entry.refPrompt = refPrompt;
    if (char.ref?.file) entry.ref = { ...char.ref };

    const variants = [];
    const vSeen = new Set();
    for (const variant of char.variants || []) {
      const vId = cleanId(variant.id);
      const look = String(variant.look || '').trim();
      if (!vId || vSeen.has(vId) || !look) continue;
      vSeen.add(vId);
      const vNote = String(variant.note || '').trim();
      const vRefPrompt = String(variant.refPrompt || '').trim();
      variants.push({
        id: vId,
        name: String(variant.name || '').trim() || vId,
        look,
        ...(vNote ? { note: vNote } : {}),
        ...(vRefPrompt ? { refPrompt: vRefPrompt } : {}),
        ...(variant.ref?.file ? { ref: { ...variant.ref } } : {}),
      });
    }
    if (variants.length) entry.variants = variants;
    cleaned.push(entry);
  }
  return cleaned;
}

function readDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

function refThumb(slug, ref, onZoom) {
  if (!ref?.file) return html`<div class="ref-empty">暂无参考图</div>`;
  const src = `/media/${slug}/${ref.file}`;
  return html`<button type="button" class="ref-thumb" onClick=${() => onZoom?.(src)}>
    <img src=${src} alt="" />
  </button>`;
}

export default function CharactersModal({ slug, open, onClose, onSaved }) {
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(false);
  const [working, setWorking] = useState('');
  const [zoom, setZoom] = useState('');
  // 每个角色卡当前看的是「基础」还是某个变种；key = char.id
  const [activeTab, setActiveTab] = useState({});
  // 自定义参考图提示词输入框展开状态；key = charId:base|variantId
  const [promptOpen, setPromptOpen] = useState({});

  useEffect(() => {
    if (!open || !slug) return;
    setList(null);
    setWorking('');
    setZoom('');
    setActiveTab({});
    setPromptOpen({});
    api(`/api/projects/${slug}`)
      .then((project) => setList(mapProject(project)))
      .catch((err) => toast(err.message, 'bad'));
  }, [open, slug]);

  useEffect(() => {
    if (!zoom) return;
    const onKey = (event) => {
      if (event.key === 'Escape') setZoom('');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoom]);

  if (!open) return null;

  const rows = list || [];

  const patch = (index, next) =>
    setList((prev) => prev.map((char, i) => (i === index ? { ...char, ...next } : char)));

  const patchVariant = (index, vIndex, next) =>
    setList((prev) =>
      prev.map((char, i) =>
        i === index
          ? { ...char, variants: char.variants.map((v, j) => (j === vIndex ? { ...v, ...next } : v)) }
          : char,
      ),
    );

  const add = () =>
    setList((prev) => [...prev, { id: nextId(prev, 'char'), name: '', look: '', variants: [] }]);
  const remove = (index) => {
    const char = rows[index];
    if (!char) return;
    const label = char.name || char.id;
    if (
      !confirm(
        `删除角色「${label}」？保存后会清掉页面对这个角色的选择（角色框保留版面），没有其它引用的参考图也会一起删掉。`
      )
    ) {
      return;
    }
    setList((prev) => prev.filter((_, i) => i !== index));
  };

  const addVariant = (index) => {
    const char = rows[index];
    if (!char) return;
    const variants = char.variants || [];
    const id = nextId(variants, 'v');
    setList((prev) =>
      prev.map((c, i) =>
        i === index
          ? { ...c, variants: [...(c.variants || []), { id, name: '', look: '', note: '' }] }
          : c,
      ),
    );
    setActiveTab((tabs) => ({ ...tabs, [charKey(char, index)]: id }));
  };

  const removeVariant = (index, vIndex) => {
    const char = rows[index];
    const variant = char?.variants?.[vIndex];
    if (!char || !variant) return;
    const label = variant.name || variant.id;
    if (
      !confirm(
        `删除变种「${label}」？保存后页面里选了这个变种的地方会退回基础角色，没有其它引用的参考图也会一起删掉。`
      )
    ) {
      return;
    }
    setList((prev) =>
      prev.map((c, i) =>
        i === index ? { ...c, variants: (c.variants || []).filter((_, j) => j !== vIndex) } : c,
      ),
    );
    const key = charKey(char, index);
    setActiveTab((tabs) => {
      if (tabs[key] !== variant.id) return tabs;
      const next = { ...tabs };
      delete next[key];
      return next;
    });
  };

  async function persist(sourceRows, { close = false, message = '' } = {}) {
    setBusy(true);
    try {
      const saved = await apiPut(`/api/projects/${slug}`, { characters: buildPayload(sourceRows) });
      onSaved?.(saved);
      setList(mapProject(saved));
      if (close) {
        toast(message || '角色表已保存');
        onClose?.();
      }
      return saved;
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    try {
      await persist(rows, { close: true, message: '角色表已保存' });
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  async function generateRef(index, vIndex) {
    const char = rows[index];
    const id = cleanId(char?.id);
    if (!id) {
      toast('先给角色填一个 id', 'bad');
      return;
    }
    const variant = vIndex === null || vIndex === undefined ? null : char.variants?.[vIndex];
    const key = `${id}:${variant?.id || 'base'}`;
    if (working) return;
    setWorking(key);
    try {
      // 生成用的是已保存的项目数据：先把当前编辑存盘
      await persist(rows, { close: false });
      const res = await apiPost(`/api/projects/${slug}/refs/generate`, {
        characterId: id,
        variantId: variant ? cleanId(variant.id) : '',
      });
      if (res.project) {
        setList(mapProject(res.project));
        onSaved?.(res.project);
      }
      toast(`参考图已生成（seed ${res.seed}${res.promptMode === 'custom' ? '，自定义提示词' : ''}）`);
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      setWorking('');
    }
  }

  async function uploadRef(index, vIndex, event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 16 * 1024 * 1024) {
      toast('图片太大了（上限 16MB）', 'bad');
      return;
    }
    const char = rows[index];
    const id = cleanId(char?.id);
    if (!id) {
      toast('先给角色填一个 id', 'bad');
      return;
    }
    const variant = vIndex === null || vIndex === undefined ? null : char.variants?.[vIndex];
    const key = `${id}:${variant?.id || 'base'}`;
    if (working) return;
    setWorking(key);
    try {
      await persist(rows, { close: false });
      const data = await readDataUrl(file);
      const res = await apiPost(`/api/projects/${slug}/refs/upload`, {
        characterId: id,
        variantId: variant ? cleanId(variant.id) : '',
        data,
      });
      if (res.project) {
        setList(mapProject(res.project));
        onSaved?.(res.project);
      }
      toast('参考图已上传');
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      setWorking('');
    }
  }

  async function clearRef(index, vIndex) {
    if (working) return;
    const nextRows = rows.map((char, i) => {
      if (i !== index) return char;
      if (vIndex === null || vIndex === undefined) {
        const { ref, ...rest } = char;
        return rest;
      }
      return {
        ...char,
        variants: (char.variants || []).map((variant, j) =>
          j === vIndex ? (() => { const { ref, ...rest } = variant; return rest; })() : variant,
        ),
      };
    });
    try {
      await persist(nextRows, { close: false });
      toast('已清除参考图');
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  /** 自定义参考图提示词：折叠编辑区，说明放 tooltip，不占页面 */
  function renderRefPrompt(index, vIndex, owner) {
    const isBase = vIndex === null || vIndex === undefined;
    const char = rows[index];
    const key = `${cleanId(char?.id)}:${isBase ? 'base' : cleanId(owner?.id)}`;
    const value = String(owner?.refPrompt || '');
    const shown = promptOpen[key] !== undefined ? promptOpen[key] : Boolean(value);
    const toggle = () => setPromptOpen((prev) => ({ ...prev, [key]: !shown }));
    const onInput = (event) => {
      const next = event.currentTarget.value;
      setPromptOpen((prev) => (prev[key] !== undefined ? prev : { ...prev, [key]: true }));
      if (isBase) patch(index, { refPrompt: next });
      else patchVariant(index, vIndex, { refPrompt: next });
    };
    return html`<div class="ref-prompt">
      <button type="button" class="ref-prompt-toggle" title=${PROMPT_TIP} onClick=${toggle}>
        <span>参考图提示词</span>
        ${value.trim() ? html`<span class="ref-prompt-badge">自定义</span>` : null}
        <span class="ref-prompt-caret">${shown ? '▾' : '▸'}</span>
      </button>
      ${shown
        ? html`<textarea
            class="textarea ref-prompt-input"
            title=${PROMPT_TIP}
            value=${value}
            onInput=${onInput}
          ></textarea>`
        : null}
    </div>`;
  }

  /** 参考图列：缩略图在上，生成按钮通栏，上传/清除在下面一行 */
  function renderRefCol(index, vIndex, owner) {
    const isBase = vIndex === null || vIndex === undefined;
    const char = rows[index];
    const key = `${cleanId(char?.id)}:${isBase ? 'base' : cleanId(owner.id)}`;
    const ref = owner?.ref;
    return html`<div class="cast-ref-col">
      <span class="cast-label">${isBase ? '基础参考图' : '变种参考图'}</span>
      <div class="ref-area">
        ${refThumb(slug, ref, setZoom)}
        <div class="ref-actions">
          <${Button}
            class="ref-gen"
            size="sm"
            icon="refresh"
            disabled=${Boolean(working) || busy}
            onClick=${() => generateRef(index, vIndex)}
          >
            ${working === key ? '生成中…' : ref ? '重新生成' : '生成参考图'}
          </${Button}>
          <div class="ref-icon-row">
            <label class="icon-btn sm" title="上传参考图" aria-label="上传参考图" style="cursor:pointer">
              <${Icon} name="upload" size=${14} />
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                style="display:none"
                onChange=${(e) => uploadRef(index, vIndex, e)}
              />
            </label>
            ${ref
              ? html`<${IconButton} icon="trash" label="清除参考图" variant="danger" size="sm" disabled=${Boolean(working)} onClick=${() => clearRef(index, vIndex)} />`
              : null}
          </div>
        </div>
      </div>
    </div>`;
  }

  return html`<${Modal}
    open=${open}
    title="角色表"
    onClose=${onClose}
    class="characters-modal"
    closeDisabled=${busy || Boolean(working) || Boolean(zoom)}
    footer=${html`<${Fragment}>
      <${Button} variant="ghost" disabled=${busy} onClick=${onClose}>取消</${Button}>
      <${Button} variant="primary" disabled=${busy || Boolean(working) || list === null} onClick=${save}>
        ${busy ? '保存中…' : '保存'}
      </${Button}>
    </${Fragment}>`}
  >
    ${list === null
      ? html`<div class="hint">读取中…</div>`
      : rows.length
        ? html`<div class="cast-list">
            ${rows.map((char, i) => {
              const variants = char.variants || [];
              const key = charKey(char, i);
              const wanted = activeTab[key] || 'base';
              const activeVariantIndex = variants.findIndex((v) => v.id === wanted);
              const tab = activeVariantIndex >= 0 ? wanted : 'base';
              const variant = activeVariantIndex >= 0 ? variants[activeVariantIndex] : null;
              return html`<section class="cast-card" key=${char.id + i}>
                <header class="cast-head">
                  <span class="cast-id">${char.id}</span>
                  <input
                    class="input cast-name"
                    placeholder="CHARACTER ONE - SHION"
                    value=${char.name}
                    onInput=${(e) => patch(i, { name: e.currentTarget.value })}
                  />
                  <input
                    class="input cast-note"
                    placeholder="备注"
                    title="备注：只给自己看"
                    value=${char.note || ''}
                    onInput=${(e) => patch(i, { note: e.currentTarget.value })}
                  />
                  <${IconButton} icon="trash" label="删除角色" variant="danger" size="sm" onClick=${() => remove(i)} />
                </header>

                <div class="cast-tabs">
                  <button
                    type="button"
                    class=${cls('cast-tab', tab === 'base' && 'on')}
                    onClick=${() => setActiveTab((tabs) => ({ ...tabs, [key]: 'base' }))}
                  >基础</button>
                  ${variants.map(
                    (item, j) => html`<button
                      type="button"
                      class=${cls('cast-tab', tab === item.id && 'on')}
                      key=${item.id + j}
                      title=${item.name || item.id}
                      onClick=${() => setActiveTab((tabs) => ({ ...tabs, [key]: item.id }))}
                    >${item.name || item.id}</button>`
                  )}
                  <${Button} size="sm" variant="ghost" icon="plus" onClick=${() => addVariant(i)}>变种</${Button}>
                </div>

                <div class="cast-body">
                  ${tab === 'base'
                    ? html`<div class="cast-panel">
                        <div class="cast-row">
                          <div class="cast-main">
                            <span class="cast-label">基础外貌</span>
                            <textarea
                              class="textarea cast-look"
                              placeholder="英文：发型、五官、肤色、体型"
                              value=${char.look}
                              onInput=${(e) => patch(i, { look: e.currentTarget.value })}
                            ></textarea>
                          </div>
                          ${renderRefCol(i, null, char)}
                        </div>
                        ${renderRefPrompt(i, null, char)}
                      </div>`
                    : variant
                      ? html`<div class="cast-panel">
                          <div class="cast-variant-head">
                            <span class="cast-id">${variant.id}</span>
                            <input
                              class="input cast-name"
                              placeholder="NUDE 15"
                              value=${variant.name}
                              onInput=${(e) => patchVariant(i, activeVariantIndex, { name: e.currentTarget.value })}
                            />
                            <input
                              class="input cast-note"
                              placeholder="备注"
                              title="备注：只给自己看"
                              value=${variant.note || ''}
                              onInput=${(e) => patchVariant(i, activeVariantIndex, { note: e.currentTarget.value })}
                            />
                            <${IconButton}
                              icon="x"
                              label="删除变种"
                              variant="danger"
                              size="sm"
                              onClick=${() => removeVariant(i, activeVariantIndex)}
                            />
                          </div>
                          <div class="cast-row">
                            <div class="cast-main">
                              <span class="cast-label">变种外貌</span>
                              <textarea
                                class="textarea cast-look"
                                placeholder="英文：15 years old, slim, medium breasts, completely naked"
                                value=${variant.look}
                                onInput=${(e) => patchVariant(i, activeVariantIndex, { look: e.currentTarget.value })}
                              ></textarea>
                            </div>
                            ${renderRefCol(i, activeVariantIndex, variant)}
                          </div>
                          ${renderRefPrompt(i, activeVariantIndex, variant)}
                        </div>`
                      : null}
                </div>
              </section>`;
            })}
          </div>`
        : html`<div class="hint">还没有角色。先在这里定义主角，页面上才能选。</div>`}

    <div class="row">
      <${Button} variant="ghost" icon="plus" onClick=${add}>角色</${Button}>
    </div>
    ${zoom
      ? html`<div class="ref-lightbox" onClick=${() => setZoom('')}>
          <img src=${zoom} alt="" onClick=${(e) => e.stopPropagation()} />
        </div>`
      : null}
  </${Modal}>`;
}
