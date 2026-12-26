// 右栏：页面属性。字段来自 config/manga.mjs 的 PAGE，加字段不用改这里。
// 「本页角色」是页面级独立配置（page.cast）：勾选角色、选对应变种，
// 添加后自动进 summary 角色表和参考图计划，不受角色框绑定；hover 展示参考图。
// 有参考图的角色可以单独调权重（page.cast[].weight），页面还可以覆盖 fidelity。
// 标了 advanced 的字段（summary.meta / summary.caption）收在「高级选项」里。
// 控件和格子表单共用 item-form 的 Field：tags / palette 这类才不会被当成文本框。

import { html, cls, toast, useState, useEffect, api } from '../lib.mjs';
import { PAGE, itemType } from '../../config/manga.mjs';
import { castOfPage, normalizeCastWeight } from '../../core/characters.mjs';
import { resolveCharacterReference, clampFidelity } from '../../core/references.mjs';
import { Field } from './item-form.mjs';
import AdvancedBox, { splitFields } from './advanced.mjs';
import { Select } from './ui.mjs';

const DEFAULT_FIDELITY = 0.85;
const clampWeight = (raw) => {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.round(Math.min(2, Math.max(0, n)) * 100) / 100;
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
  const castOf = (id) => cast.find((entry) => entry.ref === id) || null;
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

  /** 改本页角色权重；weight 传 undefined 表示恢复默认（删掉页面覆盖） */
  function setCastWeight(char, weight) {
    const nextWeight = weight === undefined ? undefined : normalizeCastWeight(weight);
    let touched = false;
    const next = cast.map((entry) => {
      if (entry.ref !== char.id || touched) return entry;
      touched = true;
      if (nextWeight === undefined) {
        const { weight: _drop, ...rest } = entry;
        return rest;
      }
      return { ...entry, weight: nextWeight };
    });
    setCast(next);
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
  const hasRef = characters.some((char) => {
    const entry = castOf(char.id);
    if (!entry) return false;
    return Boolean(resolveCharacterReference(char, entry.variant || '')?.ref?.file);
  });

  function toggleCharacter(char, on) {
    if (on) {
      if (castOf(char.id)) return;
      const firstVariant = Array.isArray(char.variants) ? char.variants[0]?.id : '';
      const entry = firstVariant ? { ref: char.id, variant: firstVariant } : { ref: char.id };
      setCast([...cast, entry]);
      return;
    }
    const removed = cast.filter((entry) => entry.ref === char.id).length;
    setCast(cast.filter((entry) => entry.ref !== char.id));
    if (removed > 1) toast(`已从本页角色移除「${char.name || char.id}」的 ${removed} 个条目`);
  }

  function setVariant(char, variant) {
    const next = [];
    let placed = false;
    for (const entry of cast) {
      if (entry.ref !== char.id) {
        next.push(entry);
        continue;
      }
      if (placed) continue;
      next.push(variant ? { ref: char.id, variant } : { ref: char.id });
      placed = true;
    }
    if (!placed) next.push(variant ? { ref: char.id, variant } : { ref: char.id });
    setCast(next);
    setHoverRef((prev) => {
      if (!prev || prev.charId !== char.id) return prev;
      const picked = resolveCharacterReference(char, variant || '');
      return { ...prev, src: picked?.ref?.file ? `/media/${slug}/${picked.ref.file}` : '' };
    });
  }

  function showRefPreview(event, char) {
    const entry = castOf(char.id);
    const variantId = entry ? entry.variant || '' : char.variants?.[0]?.id || '';
    const picked = resolveCharacterReference(char, variantId);
    const rect = event.currentTarget.getBoundingClientRect();
    setHoverRef({
      charId: char.id,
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
        ? html`<div class="col" style="gap:6px">
            ${characters.map((char) => {
              const entry = castOf(char.id);
              const active = Boolean(entry);
              const variants = Array.isArray(char.variants) ? char.variants : [];
              const currentVariant = entry?.variant || '';
              const picked = active ? resolveCharacterReference(char, currentVariant) : null;
              const hasOwnRef = Boolean(picked?.ref?.file);
              const defaultWeight = clampWeight(picked?.ref?.weight ?? 1);
              const weightValue = clampWeight(entry?.weight ?? defaultWeight);
              return html`<div
                class=${`cast-pick ${active ? 'on' : ''}`}
                key=${char.id}
                onMouseEnter=${(e) => showRefPreview(e, char)}
                onMouseLeave=${() => setHoverRef(null)}
              >
                <label class="cast-pick-main">
                  <input
                    type="checkbox"
                    checked=${active}
                    onChange=${(e) => toggleCharacter(char, e.currentTarget.checked)}
                  />
                  <span class="grow ellipsis cast-pick-name" title=${char.name || char.id}>${char.name || char.id}</span>
                </label>
                ${active && variants.length
                  ? html`<div class="cast-pick-variant-row">
                      <span class="cast-pick-variant-label">变种</span>
                      <${Select}
                        class="cast-pick-variant"
                        size="sm"
                        value=${currentVariant}
                        options=${[
                          { value: '', label: '基础' },
                          ...variants.map((variant) => ({ value: variant.id, label: variant.name || variant.id })),
                        ]}
                        onChange=${(v) => setVariant(char, v || '')}
                      />
                    </div>`
                  : null}
                ${active && hasOwnRef
                  ? html`<div class="cast-pick-weight-row">
                      <span class="cast-pick-variant-label">权重</span>
                      <input
                        type="range"
                        min="0"
                        max="2"
                        step="0.05"
                        value=${weightValue}
                        title=${`默认 ${defaultWeight.toFixed(2)}`}
                        onInput=${(e) => setCastWeight(char, Number(e.currentTarget.value))}
                      />
                      <span class="cast-pick-weight-val">${weightValue.toFixed(2)}</span>
                      <button
                        type="button"
                        class="cast-reset"
                        title="恢复默认权重"
                        disabled=${entry.weight === undefined}
                        onClick=${() => setCastWeight(char, undefined)}
                      >↺</button>
                    </div>`
                  : null}
              </div>`;
            })}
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
