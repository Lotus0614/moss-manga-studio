// 角色表：项目里的人物设定只在这里解释。
//
// 约定（唯一出处）：
//   project.characters = [{
//     id: 'hikari', name: 'CHARACTER TWO - HIKARI', look: '1girl, long straight hair, …',
//     note: '光莉，主角（只给人看）',
//     variants: [{ id: '15_nude', name: 'NUDE 15', look: '15 years old, completely naked', note: '15 岁、裸体' }],
//   }]
//   page.cast = [{ ref, variant }] 是独立的本页角色配置，和角色框（type = 'character' 的 item）无关。
//   page.items[] 里 type = 'character' 的项只存 ref + variant + desc（+ bbox），不存外貌。
//
// 基础 look 只放「永不变」的东西（脸、眼、发、肤色、体型基准）；
// 年龄、服装、裸体、道具这些会变的全塞进 variants。一个角色 → 任意多个变种。
// 角色项不给 variant 就只用基础 look（老数据、没差分的角色照旧能跑）。
//
// config/manga.mjs 不认识这个结构：它只拿到一个 resolveCharacter(ref, variant) 回调，
// 提示词怎么拼是 config 的事，数据从哪来是这里的事。

/** 项目角色表（永远返回数组） */
export function projectCharacters(project) {
  return Array.isArray(project?.characters) ? project.characters : [];
}

/** id 清洗：小写 ASCII，页面里的 ref / variant 永远是这个形状 */
export function cleanCharacterId(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '');
}

/** 内部别名 */
const cleanId = cleanCharacterId;

/** 参考图文件：只保留文件名，不存路径 / URL */
export function cleanRefFile(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  const file = text.split(/[\\/]/).pop() || '';
  return file.replace(/[^a-zA-Z0-9._-]/g, '');
}

/**
 * 角色 / 变种参考图元数据（参考人设图）。
 * 图片本体放在项目 images/ 下，这里只记文件与生成信息。
 *   base 角色：{ file, source, seed, workflow, createdAt, note }
 *   variant ：{ file, source, seed, workflow, createdAt, note }（有基础图时生成会参考基础图）
 */
export function normalizeRef(raw) {
  if (!raw) return null;
  const source = typeof raw === 'string' ? { file: raw } : raw;
  const file = cleanRefFile(source?.file || source?.image || source?.url);
  if (!file) return null;
  const out = { file };
  if (source.source === 'generated' || source.source === 'uploaded') out.source = source.source;
  const seed = Number(source.seed);
  if (Number.isFinite(seed)) out.seed = Math.trunc(seed);
  if (source.workflow) out.workflow = String(source.workflow).trim();
  const weight = Number(source.weight);
  if (Number.isFinite(weight)) out.weight = Math.min(2, Math.max(0, weight));
  const note = String(source.note || '').trim();
  if (note) out.note = note;
  if (source.createdAt) out.createdAt = String(source.createdAt);
  return out;
}

/** 一个角色的变种数组（永远返回数组） */
export function variantsOf(character) {
  return Array.isArray(character?.variants) ? character.variants : [];
}

/** 按 id 找变种，找不到返回 null */
export function variantOf(character, variantId) {
  if (!variantId) return null;
  return variantsOf(character).find((variant) => variant.id === variantId) || null;
}

/**
 * 按 id 找角色，找不到返回 null。
 * 给了变种就用「基础 + 变种」拼出来的影子角色（name 带变种标、look 是合并后的），
 * 这样 config 里的 castLine 只读 name / look，不用知道变种的存在。
 *
 * 变种 id 给了但不存在 → 返回基础角色，并挂一个 missingVariant，让编译器报 warn。
 */
export function characterById(project, id, variantId) {
  if (!id) return null;
  const char = projectCharacters(project).find((item) => item.id === id) || null;
  if (!char) return null;
  if (!variantId) return char;

  const variant = variantOf(char, variantId);
  if (!variant) return { ...char, missingVariant: String(variantId) };

  const base = String(char.look || '').trim();
  const extra = String(variant.look || '').trim();
  return {
    ...char,
    variant: variant.id,
    name: `${char.name} (${variant.name || variant.id})`,
    look: [base, extra].filter(Boolean).join(', '),
  };
}

/** 本页角色权重的清洗：可选，范围 0–2，保留两位小数；非法值返回 undefined */
export function normalizeCastWeight(raw) {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) return undefined;
  return Math.round(Math.min(2, Math.max(0, n)) * 100) / 100;
}

/** 本页角色的清洗：保留 { ref, variant?, weight? }，按 ref|variant 去重保序 */
export function normalizeCast(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    if (!raw) continue;
    const ref = cleanId(raw.ref ?? raw.character ?? raw.id ?? '');
    if (!ref) continue;
    const variant = cleanId(raw.variant ?? '');
    const key = `${ref}|${variant}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const entry = variant ? { ref, variant } : { ref };
    const weight = normalizeCastWeight(raw.weight);
    if (weight !== undefined) entry.weight = weight;
    out.push(entry);
  }
  return out;
}

/**
 * 本页角色（只认 page.cast，由右栏「本页角色」维护）。
 * 和 character 框互不绑定：角色框的外貌放哪由它自己的 castAt 决定。
 */
export function castOfPage(page) {
  return normalizeCast(page?.cast || []);
}

/** 本页用到的角色 id（去重，按出场顺序） */
export function characterRefsOfPage(page) {
  const seen = new Set();
  const ids = [];
  for (const entry of castOfPage(page)) {
    if (seen.has(entry.ref)) continue;
    seen.add(entry.ref);
    ids.push(entry.ref);
  }
  return ids;
}

/**
 * 存盘前的清洗：id 转小写 ASCII、去重、只保留 id/name/look/note/refPrompt/ref/variants
 * refPrompt 是参考图生成的自定义提示词，与 look 独立（look 进页面提示词，refPrompt 只影响参考图生成）。
 */
export function normalizeCharacters(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const id = cleanId(raw?.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const name = String(raw?.name || '').trim() || id;
    const look = String(raw?.look || '').trim();
    const note = String(raw?.note || '').trim();
    const refPrompt = String(raw?.refPrompt || '').trim();
    const ref = normalizeRef(raw?.ref);
    const entry = { id, name, look };
    if (note) entry.note = note;
    if (refPrompt) entry.refPrompt = refPrompt;
    if (ref) entry.ref = ref;
    const variants = normalizeVariants(raw?.variants);
    if (variants.length) entry.variants = variants;
    out.push(entry);
  }
  return out;
}

/** 变种的清洗：同角色内 id 去重、没有 look 的丢掉 */
export function normalizeVariants(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const id = cleanId(raw?.id);
    if (!id || seen.has(id)) continue;
    const look = String(raw?.look || '').trim();
    if (!look) continue;
    seen.add(id);
    const name = String(raw?.name || '').trim() || id;
    const note = String(raw?.note || '').trim();
    const refPrompt = String(raw?.refPrompt || '').trim();
    const ref = normalizeRef(raw?.ref);
    out.push({
      id,
      name,
      look,
      ...(note ? { note } : {}),
      ...(refPrompt ? { refPrompt } : {}),
      ...(ref ? { ref } : {}),
    });
  }
  return out;
}
