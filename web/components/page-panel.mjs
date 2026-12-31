// 右栏：页面属性。字段来自 config/manga.mjs 的 PAGE，加字段不用改这里。
// 「本页角色」是页面级独立配置（page.cast）：列表卡片形式维护，同一角色可加多条不同变种，
// 添加后进 summary 角色表和参考图计划，不受角色框绑定；hover 卡片展示对应变种参考图。
// 有参考图的条目可以单独调权重（page.cast[].weight），页面还可以覆盖 fidelity。
// 标了 advanced 的字段（summary.meta / summary.caption）收在「高级选项」里。
// 控件和格子表单共用 item-form 的 Field：tags / palette 这类才不会被当成文本框。

import { html, cls, toast, useState, useEffect, api } from '../lib.mjs';
import { PAGE, itemType } from '../../config/manga.mjs';
import { castOfPage, normalizeCastWeight } from '../../core/characters.mjs';
import { resolveCharacterReference, clampFidelity } from '../../core/references.mjs';
import { Field } from './item-form.mjs';
import AdvancedBox, { splitFields } from './advanced.mjs';
import { Select, Button, IconButton } from './ui.mjs';

const DEFAULT_FIDELITY = 0.85;
const clampWeight = (raw) => {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.round(Math.min(2, Math.max(0, n)) * 100) / 100;
};
const entryKey = (entry) => `${entry.ref}|${entry.variant || ''}`;
const buildEntry = ({ ref, variant, weight }) => {
  const out = { ref };
  if (variant) out.variant = variant;
  if (weight !== undefined) out.weight = weight;
  return out;
};

export default function PagePanel({ slug, page, mutate, setSelection, characters = [], selection = null, project = null, config = null }) {
  const [hoverRef, setHoverRef] = useState(null);
  const [wfFidelity, setWfFidelity] = useState(null);
  const cast = castOfPage(page);
  const wfName = String(config?.snapref?.name || config?.workflow?.name || '').trim();

  // 页面没覆盖 fidelity 时，显示实际会跟随的默认值：项目 > 全局 > 工作流占位符默认
  useEffect(() => {
    if (!wfName) return;
    let alive = true;
    api(`/api/workflows/${encodeURIComponent(wfName)}`)
      .then((data) => {
        if (!alive) return;
        const param = (data.params || []).find((p) => p.name === 'fidelity');
        if (param?.hasDefault && Number.isFinite(Number(param.defaultValue))) setWfFidelity(Number(param.defaultValue));
        else setWfFidelity(null);
      })
      .catch(() => {
        if (alive) setWfFidelity(null);
      });
    return () => {
      alive = false;
    };
  }, [wfName]);
  const charById = (id) => characters.find((c) => c.id === id) || null;
  const selectedIds = selection
    ? Array.isArray(selection.ids) && selection.ids.length
      ? selection.ids
      : [selection.id]
    : [];
  const [basicFields, advancedFields] = splitFields(PAGE);
  const renderField = (field) => html`<${Field}
    key=${field.key}
    field=${field}
    value=${page[field.key]}
    onChange=${(v) => mutate({ [field.key]: v })}
  />`;

  function setCast(nextCast) {
    mutate((cur) => ({ ...cur, cast: nextCast }));
  }

  /** 改第 index 张卡片（不按下标外的 ref 匹配，避免同角色多卡片时改错卡） */
  function patchCastEntry(index, nextEntry) {
    setCast(cast.map((entry, i) => (i === index ? nextEntry : entry)));
    setHoverRef(null);
  }

  function setEntryRef(index, nextRef) {
    const current = cast[index];
    const nextChar = charById(nextRef);
    if (!current || !nextChar || nextRef === current.ref) return;
    const used = new Set(cast.filter((_, i) => i !== index).map(entryKey));
    const variants = Array.isArray(nextChar.variants) ? nextChar.variants : [];
    const ids = variants.map((v) => v.id);
    const firstDefault = ids[0] || '';
    const candidates = [
      ...(current.variant && ids.includes(current.variant) ? [current.variant] : []),
      ...(firstDefault !== '' ? [firstDefault] : []),
      ...ids,
      '',
    ];
    const picked = [...new Set(candidates)].find((v) => !used.has(`${nextRef}|${v}`));
    if (picked === undefined) {
      toast(`「${nextChar.name || nextChar.id}」在本页可加的变种都已在列表里了`);
      return;
    }
    patchCastEntry(index, buildEntry({ ref: nextRef, variant: picked, weight: undefined }));
  }

  function setEntryVariant(index, variant) {
    const current = cast[index];
    if (!current || (current.variant || '') === (variant || '')) return;
    patchCastEntry(index, buildEntry({ ref: current.ref, variant: variant || '', weight: current.weight }));
  }

  function setCastWeight(index, weight) {
    const current = cast[index];
    if (!current) return;
    const nextWeight = weight === undefined ? undefined : normalizeCastWeight(weight);
    patchCastEntry(index, buildEntry({ ref: current.ref, variant: current.variant, weight: nextWeight }));
  }

  function removeCastEntry(index) {
    setCast(cast.filter((_, i) => i !== index));
    setHoverRef(null);
  }

  /** 给「添加角色」找一个尚未占用的组合：优先没进本页的角色（默认变种），其次同角色未用的变种/基础 */
  function findAddableEntry() {
    const used = new Set(cast.map(entryKey));
    for (const char of characters) {
      if (cast.some((e) => e.ref === char.id)) continue;
      const firstVariant = char.variants?.[0]?.id || '';
      const entry = buildEntry({ ref: char.id, variant: firstVariant });
      if (!used.has(entryKey(entry))) return entry;
    }
    for (const char of characters) {
      const candidates = [...(char.variants || []).map((v) => v.id), ''];
      for (const v of candidates) {
        const entry = buildEntry({ ref: char.id, variant: v });
        if (!used.has(entryKey(entry))) return entry;
      }
    }
    return null;
  }

  const addableEntry = findAddableEntry();
  function addCharacter() {
    const next = findAddableEntry();
    if (!next) {
      toast('所有角色及其变种都已在列表里了');
      return;
    }
    setCast([...cast, next]);
  }

  /** 页面级 fidelity 覆盖；undefined 表示恢复跟随项目 / 全局 / 工作流默认 */
  function setPageFidelity(value) {
    const nextValue = value === undefined ? undefined : clampFidelity(value);
    mutate((cur) => {
      const next = { ...cur };
      if (nextValue === undefined) delete next.fidelity;
      else next.fidelity = nextValue;
      return next;
    });
  }

  const inheritedFidelityRaw =
    project?.params?.fidelity ?? config?.params?.fidelity ?? wfFidelity ?? DEFAULT_FIDELITY;
  const inheritedFidelity = Number.isFinite(Number(inheritedFidelityRaw))
    ? clampFidelity(inheritedFidelityRaw)
    : DEFAULT_FIDELITY;
  const pageFidelity = clampFidelity(page.fidelity);
  const fidelityValue = pageFidelity ?? inheritedFidelity;
  const hasRef = cast.some((entry) => {
    const char = charById(entry.ref);
    if (!char) return false;
    return Boolean(resolveCharacterReference(char, entry.variant || '')?.ref?.file);
  });

  function showRefPreview(event, char, entry) {
    if (window.matchMedia?.('(hover: none), (max-width: 900px)')?.matches) return;
    const variantId = entry?.variant || '';
    const picked = resolveCharacterReference(char, variantId);
    const rect = event.currentTarget.getBoundingClientRect();
    setHoverRef({
      src: picked?.ref?.file ? `/media/${slug}/${picked.ref.file}` : '',
      name: char.name || char.id,
      left: Math.max(8, rect.left - 236),
      top: Math.max(8, Math.min(window.innerHeight - 170, rect.top - 6)),
    });
  }

  return html`<div class="col inspect-cards">
    <section class="inspect-card">
      <div class="inspect-card-title">页面设置</div>
      <div class="col" style="gap:12px">
        ${basicFields.map(renderField)}
        ${advancedFields.length
          ? html`<${AdvancedBox} key=${page.id} fields=${advancedFields} source=${page}>
              ${advancedFields.map(renderField)}
            </${AdvancedBox}>`
          : null}
      </div>
    </section>

    <section class="inspect-card">
      <div class="inspect-card-title">
        本页角色
        <span class="count">${cast.length}</span>
      </div>
      ${characters.length
        ? html`<div class="page-cast-list">
            ${cast.length === 0 ? html`<span class="hint">还没有本页角色，点下面「添加角色」加入。</span>` : null}
            ${cast.map((entry, index) => {
              const char = charById(entry.ref);
              const variants = Array.isArray(char?.variants) ? char.variants : [];
              const currentVariant = entry.variant || '';
              const variantLabel = currentVariant
                ? variants.find((v) => v.id === currentVariant)?.name || currentVariant
                : '基础';
              const picked = char ? resolveCharacterReference(char, currentVariant) : null;
              const hasOwnRef = Boolean(picked?.ref?.file);
              const defaultWeight = clampWeight(picked?.ref?.weight ?? 1);
              const weightValue = clampWeight(entry.weight ?? defaultWeight);
              const charOptions = charOptionsFor(entry.ref, characters);
              // 已被本列表其他卡片占用的变种不再放进当前卡选项，天然杜绝重复 ref|variant
              const usedByOtherCards = new Set(
                cast.filter((_, i) => i !== index && cast[i].ref === entry.ref).map((e) => e.variant || '')
              );
              const variantOptions = [
                ...(currentVariant === '' || !usedByOtherCards.has('') ? [{ value: '', label: '基础' }] : []),
                ...variants
                  .filter((v) => v.id === currentVariant || !usedByOtherCards.has(v.id))
                  .map((v) => ({ value: v.id, label: v.name || v.id })),
              ];
              if (currentVariant && !variantOptions.some((o) => o.value === currentVariant)) {
                variantOptions.push({ value: currentVariant, label: variantLabel });
              }
              return html`<div
                class="page-cast-card"
                key=${index}
                onMouseEnter=${(e) => char && showRefPreview(e, char, entry)}
                onMouseLeave=${() => setHoverRef(null)}
              >
                <div class="page-cast-head">
                  <${Select}
                    class="page-cast-char"
                    size="sm"
                    value=${entry.ref}
                    options=${charOptions}
                    onChange=${(v) => setEntryRef(index, v)}
                  />
                  <${IconButton}
                    icon="trash"
                    label="从本页移除"
                    title="从本页角色移除（只移除这张卡，不影响画布上的角色框和角色表设定）"
                    variant="ghost"
                    size="sm"
                    class="page-cast-del"
                    onClick=${() => removeCastEntry(index)}
                  />
                </div>
                <div class="page-cast-row">
                  <span class="page-cast-label">变种</span>
                  <${Select}
                    class="page-cast-variant"
                    size="sm"
                    value=${currentVariant}
                    options=${variantOptions}
                    onChange=${(v) => setEntryVariant(index, v || '')}
                  />
                </div>
                ${hasOwnRef
                  ? html`<div class="page-cast-row">
                      <span class="page-cast-label">权重</span>
                      <input
                        type="range"
                        min="0"
                        max="2"
                        step="0.05"
                        value=${weightValue}
                        title=${`默认 ${defaultWeight.toFixed(2)}`}
                        onInput=${(e) => setCastWeight(index, Number(e.currentTarget.value))}
                      />
                      <span class="cast-pick-weight-val">${weightValue.toFixed(2)}</span>
                      <button
                        type="button"
                        class="cast-reset"
                        title="恢复默认权重"
                        disabled=${entry.weight === undefined}
                        onClick=${() => setCastWeight(index, undefined)}
                      >↺</button>
                    </div>`
                  : null}
              </div>`;
            })}
            <${Button}
              icon="plus"
              size="sm"
              class="page-cast-add"
              disabled=${!addableEntry}
              onClick=${addCharacter}
            >添加角色</${Button}>
            ${hasRef
              ? html`<div class="cast-fidelity">
                  <div class="cast-fidelity-head">
                    <span class="grow cast-fidelity-name">参考保真度 <span class="mono small">fidelity</span></span>
                    <span class="cast-pick-weight-val">${fidelityValue.toFixed(2)}</span>
                    <button
                      type="button"
                      class="cast-reset"
                      title="恢复默认保真度"
                      disabled=${pageFidelity === undefined}
                      onClick=${() => setPageFidelity(undefined)}
                    >↺</button>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value=${fidelityValue}
                    onInput=${(e) => setPageFidelity(Number(e.currentTarget.value))}
                  />
                  <span class="hint">${pageFidelity !== undefined
                    ? `仅本页生效 · 默认 ${inheritedFidelity.toFixed(2)}`
                    : `跟随项目 / 全局设置（${inheritedFidelity.toFixed(2)}）`}</span>
                </div>`
              : null}
          </div>`
        : html`<span class="hint">项目还没有角色，点顶栏「角色表」添加。</span>`}
    </section>

    <section class="inspect-card">
      <div class="inspect-card-title">
        本页内容
        <span class="count">${page.items.length}</span>
      </div>
      <div class="col" style="gap:4px">
        ${page.items.length
          ? page.items.map(
              (it, i) => html`<div
                class=${cls('rowitem', `type-${it.type}`, selectedIds.includes(it.id) && 'on')}
                key=${it.id || i}
                onClick=${() => setSelection({ kind: it.type, id: it.id })}
              >
                <span class="row-type">${itemType(it.type)?.label || it.type}${it.type === 'panel' ? i + 1 : ''}</span>
                <span class="grow ellipsis">${(it.text || it.caption || it.ref || it.note || '（空）').slice(0, 40)}</span>
              </div>`
            )
          : html`<span class="hint">还没有内容，用画布右下角的按钮加一个。</span>`}
      </div>
    </section>

    ${hoverRef
      ? html`<div
          class="cast-ref-hover"
          style=${`left:${hoverRef.left}px;top:${hoverRef.top}px`}
        >
          ${hoverRef.src
            ? html`<img src=${hoverRef.src} alt=${hoverRef.name} />`
            : html`<div class="cast-ref-empty">暂无参考图</div>`}
        </div>`
      : null}
  </div>`;
}

function charOptionsFor(currentRef, characters) {
  const opts = characters.map((c) => ({ value: c.id, label: c.name || c.id }));
  if (currentRef && !opts.some((o) => o.value === currentRef)) {
    return [{ value: currentRef, label: currentRef }, ...opts];
  }
  return opts;
}
