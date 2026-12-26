// 角色参考图（SnapRef）：把「本页用了哪些角色」映射成 SnapRef 的占位符取值。
//
// 约定：
//   - 角色 / 变种都可以挂一张参考人设图（ref 元数据见 characters.mjs）
//   - 变种有 ref 就用变种的；没有就回退角色的基础 ref
//   - 同一角色同页出现多个变种：参考图只取第一次出现的变种，并给 warning
//   - 本页一张可用参考图都没有 → enable_snapref=false，不上传、不走 SnapRef 工作流
//
// 这个模块是纯函数：不读文件、不连 ComfyUI，输出给 render / CLI / 测试共用。

import { projectCharacters, variantOf, castOfPage } from './characters.mjs';

export const MAX_REFS = 8;
export const SNAPREF_INSTALL_URL = 'https://hf-mirror.com/0ppxnhximxr/SnapRef-Moss-v4';

const REF_SLOT = /^reference_[1-8]$/;
const WEIGHT_SLOT = /^weight_[1-8]$/;

/** 这些占位符由渲染层自动填，不在项目 / 全局设置表单里手填 */
export function isSnaprefAutoParam(name) {
  const key = String(name || '');
  return (
    key === 'enable_snapref' ||
    key === 'multi_character' ||
    key === 'mix_roles' ||
    REF_SLOT.test(key) ||
    WEIGHT_SLOT.test(key)
  );
}

/** 参考图在 ComfyUI input 里的固定上传目录 + 文件名（内容寻址，重跑同图路径不变） */
export function remoteRefPath(file) {
  const name = String(file || '').split(/[\\/]/).pop() || '';
  return `moss_ref/${name}`;
}

/** 某个角色 + 变种最终用哪张参考图 */
export function resolveCharacterReference(character, variantId) {
  if (!character) return null;
  const variant = variantId ? variantOf(character, variantId) : null;
  if (variant?.ref?.file) {
    return { ref: variant.ref, from: 'variant', variantId: variant.id };
  }
  if (character.ref?.file) {
    return { ref: character.ref, from: 'base', variantId: variant?.id || '' };
  }
  return null;
}

const clampWeight = (raw) => {
  if (raw === null || raw === undefined || raw === '') return 1;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.round(Math.min(2, Math.max(0, n)) * 100) / 100;
};

/** 页面级 SnapRef fidelity：可选，范围 0–1；非法值返回 undefined */
export function clampFidelity(raw) {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) return undefined;
  return Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;
}

/**
 * 生成一页的参考图计划。
 * @param {{page:object, project:object, opts?:object}} input
 */
export function planPageReferences({ page, project, opts = {} } = {}) {
  const warnings = [];
  const chars = projectCharacters(project);
  const byId = new Map(chars.map((char) => [char.id, char]));
  const disabled =
    Boolean(opts.noRef || opts['no-ref']) || project?.useRefs === false;

  const entries = new Map();
  const variantWarned = new Set();
  const cast = castOfPage(page);
  cast.forEach((entry, index) => {
    const char = byId.get(entry.ref);
    if (!char) return;
    const variantId = String(entry.variant || '');
    const target = `cast:${index}`;
    if (!entries.has(char.id)) {
      const picked = resolveCharacterReference(char, variantId);
      entries.set(char.id, {
        charId: char.id,
        variantId,
        firstVariantId: variantId,
        from: picked?.from || null,
        ref: picked?.ref || null,
        weight: entry.weight,
        itemId: target,
      });
      return;
    }
    const previous = entries.get(char.id);
    if (previous.variantId !== variantId) {
      // 参考图仍带上：第一次出现的变种没图、后面的变种有图时也能用上
      if (!previous.ref) {
        const picked = resolveCharacterReference(char, variantId);
        if (picked) {
          previous.ref = picked.ref;
          previous.from = picked.from;
          previous.variantId = variantId;
          previous.weight = entry.weight;
        }
      }
      if (!variantWarned.has(char.id)) {
        variantWarned.add(char.id);
        warnings.push({
          level: 'warn',
          code: 'character.ref.multiVariant',
          message: `同一页里角色「${char.id}」出现了多个变种，参考图只采用第一次出现的变种「${previous.firstVariantId || '基础'}」（或其后第一个有参考图的变种）`,
          target,
        });
      }
    }
  });

  const allRefs = [];
  for (const entry of entries.values()) {
    if (!entry.ref) {
      if (project?.useRefs === true) {
        warnings.push({
          level: 'warn',
          code: 'character.ref.missing',
          message: `角色「${entry.charId}」还没有参考图，本页只靠外貌文本`,
          target: entry.itemId,
        });
      }
      continue;
    }
    allRefs.push(entry);
  }

  const picked = disabled ? [] : allRefs.slice(0, MAX_REFS);
  if (!disabled && allRefs.length > MAX_REFS) {
    warnings.push({
      level: 'warn',
      code: 'character.ref.limit',
      message: `本页有 ${allRefs.length} 个带参考图的角色，SnapRef 最多支持 ${MAX_REFS} 张，多出的已忽略`,
    });
  }

  const refs = picked.map((entry, index) => ({
    slot: index + 1,
    charId: entry.charId,
    variantId: entry.variantId,
    from: entry.from,
    file: entry.ref.file,
    weight: clampWeight(entry.weight ?? entry.ref.weight),
    remote: remoteRefPath(entry.ref.file),
  }));

  const enabled = refs.length > 0;
  const pageFidelity = clampFidelity(page?.fidelity);
  const values = {
    enable_snapref: enabled,
    multi_character: refs.length > 1,
  };
  if (enabled && pageFidelity !== undefined) values.fidelity = pageFidelity;
  for (let i = 1; i <= MAX_REFS; i += 1) {
    const ref = refs[i - 1];
    values[`reference_${i}`] = ref ? ref.remote : 'none';
    values[`weight_${i}`] = ref ? ref.weight : 1;
  }
  values.mix_roles = Array.from({ length: MAX_REFS }, (_, i) => (i < refs.length ? 'char' : 'style')).join(',');

  return {
    enabled,
    disabled: disabled && allRefs.length > 0,
    refs,
    multiCharacter: refs.length > 1,
    values,
    warnings,
    /** 给版本记录看的快照（不含临时上传路径） */
    snapshot: enabled
      ? {
          enabled: true,
          multiCharacter: refs.length > 1,
          refs: refs.map((ref) => ({
            slot: ref.slot,
            charId: ref.charId,
            variant: ref.variantId,
            from: ref.from,
            file: ref.file,
            weight: ref.weight,
          })),
        }
      : { enabled: false, refs: [] },
  };
}

export default { planPageReferences, resolveCharacterReference, isSnaprefAutoParam };
