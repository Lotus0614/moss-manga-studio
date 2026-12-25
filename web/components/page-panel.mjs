// 右栏：页面属性。字段来自 config/manga.mjs 的 PAGE，加字段不用改这里。
// 「本页角色」是页面级独立配置（page.cast）：勾选角色、选对应变种，
// 添加后自动进 summary 角色表和参考图计划，不受角色框绑定；hover 展示参考图。
// 标了 advanced 的字段（summary.meta / summary.caption）收在「高级选项」里。
// 控件和格子表单共用 item-form 的 Field：tags / palette 这类才不会被当成文本框。

import { html, cls, toast, useState } from '../lib.mjs';
import { PAGE, itemType } from '../../config/manga.mjs';
import { castOfPage } from '../../core/characters.mjs';
import { resolveCharacterReference } from '../../core/references.mjs';
import { Field } from './item-form.mjs';
import AdvancedBox, { splitFields } from './advanced.mjs';
import { Select } from './ui.mjs';

export default function PagePanel({ slug, page, mutate, setSelection, characters = [], selection = null }) {
  const [hoverRef, setHoverRef] = useState(null);
  const cast = castOfPage(page);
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
              </div>`;
            })}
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
