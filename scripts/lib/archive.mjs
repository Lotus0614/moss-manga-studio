// 存档读写：项目 / 页面 / 版本 / 图片。
//
// 目录结构：
//   <archive>/projects/<slug>/project.json
//                             pages/pNN.json
//                             versions.json + versions/<id>.json
//                             images/<sha256>.<ext>

import { mkdir, readdir, rm, stat, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { now, normalizePage, createPage as makePage, pageSize } from '../../core/manga-doc.mjs';
import { readJson, writeJson } from './config.mjs';
import { diffPage } from './diff.mjs';

/** 存档只建「项目数据」这半边，配置不在这里 */
export async function ensureArchive(dir) {
  await mkdir(join(dir, 'projects'), { recursive: true });
  return dir;
}

const projectsDir = (dir) => join(dir, 'projects');
const projectDir = (dir, slug) => join(projectsDir(dir), slug);
const pagesDir = (dir, slug) => join(projectDir(dir, slug), 'pages');
const imagesDir = (dir, slug) => join(projectDir(dir, slug), 'images');
const versionsDir = (dir, slug) => join(projectDir(dir, slug), 'versions');
const versionsFile = (dir, slug) => join(projectDir(dir, slug), 'versions.json');

const statusError = (message, status = 400) => Object.assign(new Error(message), { status });

/** 只保留 ASCII：目录名要能在任何 shell、zip、git 里安全传递 */
export function slugify(name) {
  const ascii = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return ascii.length >= 2 ? ascii : `proj-${Date.now().toString(36).slice(-6)}`;
}

// ---------------------------------------------------------------- 项目

export async function listProjects(dir) {
  const entries = await readdir(projectsDir(dir), { withFileTypes: true }).catch(() => []);
  const out = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const project = await readJson(join(projectsDir(dir), entry.name, 'project.json'), null);
    if (project) out.push(project);
  }
  return out.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

export async function getProject(dir, slug) {
  const project = await readJson(join(projectDir(dir, slug), 'project.json'), null);
  if (!project) return null;
  project.pages = Array.isArray(project.pages) ? project.pages : [];
  project.characters = Array.isArray(project.characters) ? project.characters : [];
  return project;
}

export async function saveProject(dir, project) {
  await mkdir(projectDir(dir, project.slug), { recursive: true });
  await mkdir(pagesDir(dir, project.slug), { recursive: true });
  await writeJson(join(projectDir(dir, project.slug), 'project.json'), project);
  return project;
}

export async function createProject(dir, { name, size = 'page', canvas, defaults, useRefs = false, params } = {}) {
  const base = slugify(name);
  let slug = base;
  let n = 2;
  while (await getProject(dir, slug)) slug = `${base}-${n++}`;
  const project = {
    id: slug,
    slug,
    name: String(name || slug),
    size,
    canvas: Array.isArray(canvas) ? canvas : [896, 1152],
    defaults: defaults || { style: 'mono', vertical: true },
    useRefs: Boolean(useRefs),
    characters: [],
    pages: [],
    createdAt: now(),
    ...(params && Object.keys(params).length ? { params: { ...params } } : {}),
  };
  await saveProject(dir, project);
  await mkdir(imagesDir(dir, slug), { recursive: true });
  return project;
}

export async function removeProject(dir, slug) {
  await rm(projectDir(dir, slug), { recursive: true, force: true });
}

// ---------------------------------------------------------------- 页面

export async function listPages(dir, slug) {
  const files = await readdir(pagesDir(dir, slug)).catch(() => []);
  const out = [];
  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    const raw = await readJson(join(pagesDir(dir, slug), file), null);
    if (!raw) continue;
    const page = normalizePage(raw);
    out.push({
      id: page.id,
      index: page.index,
      title: page.title,
      panels: page.items.filter((it) => it.type === 'panel').length,
      bubbles: page.items.filter((it) => it.type === 'bubble').length,
      items: page.items.length,
    });
  }
  return out.sort((a, b) => a.index - b.index);
}

export async function getPage(dir, slug, ref) {
  const pageId = await resolvePageId(dir, slug, ref);
  if (!pageId) return null;
  const raw = await readJson(join(pagesDir(dir, slug), `${pageId}.json`), null);
  return raw ? normalizePage(raw) : null;
}

/** --page 3 或 --page p03 都接受 */
export async function resolvePageId(dir, slug, ref) {
  const pages = await listPages(dir, slug);
  const text = String(ref ?? '').trim();
  if (!text) return null;
  const byId = pages.find((p) => p.id === text);
  if (byId) return byId.id;
  const index = Number(text);
  if (Number.isFinite(index)) return pages.find((p) => p.index === index)?.id || null;
  return null;
}

async function nextPageId(dir, slug) {
  const pages = await listPages(dir, slug);
  const max = pages.reduce((acc, p) => {
    const n = Number(String(p.id).replace(/\D/g, ''));
    return Number.isFinite(n) ? Math.max(acc, n) : acc;
  }, 0);
  return `p${String(max + 1).padStart(2, '0')}`;
}

/**
 * 新建一页。默认给「一个占满整页的框」当起手，不是版式预设——
 * 怎么排由用户/AI 自己拖。
 */
export async function createPage(dir, slug, { title = '', size, items } = {}) {
  const project = await getProject(dir, slug);
  if (!project) throw new Error(`项目不存在：${slug}`);
  const pages = await listPages(dir, slug);
  const id = await nextPageId(dir, slug);
  const sizes = { page: [896, 1152], 'page-hd': [1152, 1920], square: [1024, 1024], wide: [1536, 1024] };
  const pageSize = size || (Array.isArray(project.canvas) ? project.canvas : null) || sizes[project.size] || sizes.page;
  const initialItems =
    items ||
    [
      { type: 'panel', bbox: [8, 8, pageSize[0] - 8, pageSize[1] - 8] },
    ];
  const defaults = project.defaults || {};
  const page = normalizePage(
    makePage({
      id,
      index: pages.length + 1,
      title,
      size: pageSize,
      items: initialItems,
      ...(defaults.style ? { style: defaults.style } : {}),
      ...(typeof defaults.vertical === 'boolean' ? { vertical: defaults.vertical } : {}),
    })
  );
  const saved = await writePageFile(dir, slug, page, { op: 'create' });
  project.pages = [...pages.map((p) => p.id), id];
  await saveProject(dir, project);
  return saved;
}

/**
 * 保存页面：有改动时写文件，返回本次语义 ops。
 * @returns {{page:object, ops:Array}}
 */
export async function savePage(dir, slug, page) {
  const before = await readJson(join(pagesDir(dir, slug), `${page.id}.json`), null);
  const normalized = normalizePage(page);
  return writePageFile(dir, slug, normalized, { before });
}

async function writePageFile(dir, slug, page, { before = null, op = null } = {}) {
  const normalized = normalizePage(page);
  const ops = before ? diffPage(normalizePage(before), normalized) : op ? [{ op, target: 'page', index: normalized.index }] : [];

  if (before && ops.length === 0) {
    return { page: normalized, ops: [] };
  }

  await writeJson(join(pagesDir(dir, slug), `${normalized.id}.json`), normalized);
  return { page: normalized, ops };
}

/**
 * 按给定顺序重写页面 index = 1..N（不改 id / 文件名），同步 project.pages
 * 与 versions.items[].pageIndex。返回 { pages, indexByPage }。
 */
async function writePageOrder(dir, slug, finalOrder) {
  const indexByPage = new Map();
  let index = 1;
  for (const id of finalOrder) {
    const raw = await readJson(join(pagesDir(dir, slug), `${id}.json`), null);
    if (!raw) continue;
    if (raw.index !== index) {
      raw.index = index;
      await writeJson(join(pagesDir(dir, slug), `${id}.json`), raw);
    }
    indexByPage.set(id, index);
    index += 1;
  }
  const project = await getProject(dir, slug);
  if (project) {
    project.pages = finalOrder;
    await saveProject(dir, project);
  }
  const store = await getVersions(dir, slug);
  let storeChanged = false;
  for (const item of store.items) {
    const next = indexByPage.get(item.page);
    if (next !== undefined && item.pageIndex !== next) {
      item.pageIndex = next;
      storeChanged = true;
    }
  }
  if (storeChanged) await writeStore(dir, slug, store);
  return { pages: await listPages(dir, slug), indexByPage };
}

export async function removePage(dir, slug, ref) {
  const pageId = await resolvePageId(dir, slug, ref);
  if (!pageId) throw statusError(`找不到页面：${ref}`, 404);
  await rm(join(pagesDir(dir, slug), `${pageId}.json`), { force: true });

  const store = await getVersions(dir, slug);
  const removedVersions = store.items.filter((item) => item.page === pageId).length;
  store.items = store.items.filter((item) => item.page !== pageId);
  delete store.currentByPage[pageId];
  await writeStore(dir, slug, store);

  const remaining = (await listPages(dir, slug)).map((p) => p.id);
  const { pages } = await writePageOrder(dir, slug, remaining);
  const pruned = await pruneUnusedAssets(dir, slug);
  return { pageId, removedVersions, pruned, pages };
}

/** 重排页序：传入页面 id 或序号的数组 */
export async function reorderPages(dir, slug, order) {
  const pages = await listPages(dir, slug);
  const ids = order
    .map((ref) => pages.find((p) => p.id === String(ref) || p.index === Number(ref))?.id)
    .filter(Boolean);
  const rest = pages.map((p) => p.id).filter((id) => !ids.includes(id));
  const finalOrder = [...ids, ...rest];
  const { pages: next } = await writePageOrder(dir, slug, finalOrder);
  return next;
}

// ---------------------------------------------------------------- 版本

export async function getVersions(dir, slug) {
  const raw = (await readJson(versionsFile(dir, slug), null)) || {};
  const items = Array.isArray(raw.items) ? raw.items : [];
  const currentByPage = { ...(raw.currentByPage || {}) };
  // 兼容旧格式：单个 current 字符串，归到它所属的那一页
  if (raw.current && !Object.keys(currentByPage).length) {
    const picked = items.find((v) => v.id === raw.current);
    if (picked) currentByPage[picked.page] = picked.id;
  }
  // 有图但没有采用记录的页，默认取该页最新一版（不覆盖已有的选择）
  const latestByPage = {};
  for (const item of items) latestByPage[item.page] = item.id;
  for (const [pageId, versionId] of Object.entries(latestByPage)) {
    if (!currentByPage[pageId]) currentByPage[pageId] = versionId;
  }
  // 版本号单调递增：删掉最大号之后也不复用（老存档没写 nextId 时取现有最大号 + 1）
  const maxId = items.reduce((acc, item) => {
    const n = Number(String(item?.id || '').replace(/^v/i, ''));
    return Number.isFinite(n) ? Math.max(acc, n) : acc;
  }, 0);
  const saved = Number(raw.nextId);
  const nextId = Number.isFinite(saved) && saved > maxId ? Math.trunc(saved) : maxId + 1;
  return { currentByPage, items, nextId };
}

async function writeStore(dir, slug, store) {
  await writeJson(versionsFile(dir, slug), {
    currentByPage: store.currentByPage || {},
    items: store.items || [],
    nextId: store.nextId || 1,
  });
}

/** 某一页当前采用的版本 id */
export function currentOf(store, pageId) {
  return store?.currentByPage?.[pageId] || '';
}

export async function addVersion(dir, slug, version) {
  const project = await getProject(dir, slug);
  if (!project) {
    await pruneUnusedAssets(dir, slug).catch(() => {});
    throw statusError('项目已被删除，无法保存版本', 404);
  }
  const store = await getVersions(dir, slug);
  const seq = store.nextId || 1;
  const id = `v${String(seq).padStart(3, '0')}`;
  const { items: snapshotItems, ...rest } = version || {};
  const hasLayout = Array.isArray(snapshotItems);
  const item = { id, at: now(), kind: 'render', ...rest, ...(hasLayout ? { hasLayout: true } : {}) };
  store.items.push(item);
  store.currentByPage[item.page] = id;
  store.nextId = seq + 1;
  await writeStore(dir, slug, store);
  // 出图 / 修图留一份可复盘的原文与当时的版面 items 快照（应用版本只恢复 items）
  if (version.promptJson || version.editPrompt || hasLayout) {
    await writeJson(join(versionsDir(dir, slug), `${id}.json`), {
      id,
      page: version.page,
      kind: version.kind || 'render',
      base: version.base,
      image: version.image,
      prompt: version.promptJson || version.prompt,
      editPrompt: version.editPrompt,
      overlay: version.overlay,
      marks: version.marks,
      seed: version.seed,
      ...(hasLayout ? { items: JSON.parse(JSON.stringify(snapshotItems)) } : {}),
      ...(version.snapref ? { snapref: version.snapref } : {}),
    });
  }
  return item;
}

export async function setCurrentVersion(dir, slug, pageId, versionId) {
  const store = await getVersions(dir, slug);
  const picked = store.items.find((v) => v.id === versionId);
  if (!picked) throw statusError(`版本不存在：${versionId}`, 404);
  if (pageId && picked.page !== pageId) throw statusError(`版本 ${versionId} 不属于第 ${pageId} 页`, 400);
  store.currentByPage[picked.page] = versionId;
  await writeStore(dir, slug, store);
  return store;
}

/** 删除一个版本：当前版被删就回退到该页最新剩余版本，没版本则回到无图状态 */
export async function removeVersion(dir, slug, pageId, versionId) {
  const store = await getVersions(dir, slug);
  const found = store.items.find((v) => v.id === versionId);
  if (!found) throw statusError(`版本不存在：${versionId}`, 404);
  if (pageId && found.page !== pageId) throw statusError(`版本 ${versionId} 不属于第 ${pageId} 页`, 400);
  store.items = store.items.filter((v) => v.id !== versionId);
  const removed = found;
  if (store.currentByPage[removed.page] === versionId) {
    const left = store.items.filter((v) => v.page === removed.page);
    if (left.length) store.currentByPage[removed.page] = left[left.length - 1].id;
    else delete store.currentByPage[removed.page];
  }
  await writeStore(dir, slug, store);
  const pruned = await pruneUnusedAssets(dir, slug);
  return { removed, store, pruned };
}

/** 应用版本：只恢复该版本保存的版面 items，页面/项目设置保持当前值，并切换采用图 */
export async function applyVersion(dir, slug, pageId, versionId) {
  const store = await getVersions(dir, slug);
  const picked = store.items.find((v) => v.id === versionId);
  if (!picked) throw statusError(`版本不存在：${versionId}`, 404);
  if (pageId && picked.page !== pageId) throw statusError(`版本 ${versionId} 不属于第 ${pageId} 页`, 400);
  const page = await getPage(dir, slug, picked.page);
  if (!page) throw statusError(`找不到页面：${picked.page}`, 404);
  const snapshot = await readJson(join(versionsDir(dir, slug), `${versionId}.json`), null);
  if (!snapshot || !Array.isArray(snapshot.items)) {
    throw statusError('这个版本没有保存版面快照，不能应用', 400);
  }
  const saved = await savePage(dir, slug, {
    ...page,
    items: JSON.parse(JSON.stringify(snapshot.items)),
  });
  store.currentByPage[page.id] = versionId;
  await writeStore(dir, slug, store);
  return { page: saved.page, store };
}

// ---------------------------------------------------------------- 资源清理

/** 只留文件名：版本里的 image / overlay 是 URL，file 是文件名 */
function fileBase(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  const name = text.split(/[?#]/)[0].split(/[\\/]/).pop() || '';
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/**
 * 清理项目里没有任何引用的图片与孤立版本快照。
 * 图片以内容 hash 命名，可能被多页 / 多版本 / 参考图共用：
 * 只有完全不被 project.characters（基础 + 变种 ref）和 versions.json 各版本的
 * file / image / overlay 引用时才删除。
 */
export async function pruneUnusedAssets(dir, slug) {
  const project = await getProject(dir, slug);
  const store = await getVersions(dir, slug);
  const referenced = new Set();
  for (const char of project?.characters || []) {
    if (char?.ref?.file) referenced.add(fileBase(char.ref.file));
    for (const variant of char?.variants || []) {
      if (variant?.ref?.file) referenced.add(fileBase(variant.ref.file));
    }
  }
  for (const version of store.items) {
    for (const key of ['file', 'image', 'overlay']) {
      if (version?.[key]) referenced.add(fileBase(version[key]));
    }
  }

  let images = 0;
  const imageEntries = await readdir(imagesDir(dir, slug), { withFileTypes: true }).catch(() => []);
  for (const entry of imageEntries) {
    if (!entry.isFile() || referenced.has(entry.name)) continue;
    await rm(join(imagesDir(dir, slug), entry.name), { force: true });
    images += 1;
  }

  let snapshots = 0;
  const liveIds = new Set(store.items.map((v) => v.id));
  const snapshotEntries = await readdir(versionsDir(dir, slug), { withFileTypes: true }).catch(() => []);
  for (const entry of snapshotEntries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const id = entry.name.slice(0, -'.json'.length);
    if (liveIds.has(id)) continue;
    await rm(join(versionsDir(dir, slug), entry.name), { force: true });
    snapshots += 1;
  }
  // 项目本体已经不存在（例如出图期间项目被删）：把残留的空目录一起收掉
  if (!project) {
    await rm(projectDir(dir, slug), { recursive: true, force: true });
  }
  return { images, snapshots };
}

/**
 * 角色表删除级联：对比前后角色表，清掉页面上对已删角色 / 已删变种的引用。
 *   - 删除角色：page.cast 去掉该角色；character 框保留版面，清空 ref 与 variant
 *   - 删除变种：page.cast 里指向该变种的条目降级为基础角色（normalizeCast 去重）；
 *               character 框清空 variant，保留 ref
 * 页面里其他设置与 character 框的 bbox 不动。
 */
export async function cascadeCharacterChanges(dir, slug, beforeCharacters, afterCharacters) {
  const before = Array.isArray(beforeCharacters) ? beforeCharacters : [];
  const after = Array.isArray(afterCharacters) ? afterCharacters : [];
  const afterMap = new Map(after.map((char) => [char.id, char]));
  const removedCharacters = new Set();
  const removedVariants = new Map(); // ref -> Set(variantId)
  for (const char of before) {
    const next = afterMap.get(char.id);
    if (!next) {
      removedCharacters.add(char.id);
      continue;
    }
    const nextVariants = new Set((next.variants || []).map((variant) => variant.id));
    const dropped = new Set();
    for (const variant of char.variants || []) {
      if (!nextVariants.has(variant.id)) dropped.add(variant.id);
    }
    if (dropped.size) removedVariants.set(char.id, dropped);
  }
  if (!removedCharacters.size && !removedVariants.size) {
    return { removedCharacters: 0, removedVariants: 0, pages: 0 };
  }

  let touchedPages = 0;
  for (const summary of await listPages(dir, slug)) {
    const page = await getPage(dir, slug, summary.id);
    if (!page) continue;
    let changed = false;

    if (Array.isArray(page.cast) && page.cast.length) {
      const nextCast = page.cast.filter((entry) => !removedCharacters.has(entry.ref));
      if (nextCast.length !== page.cast.length) changed = true;
      const adjusted = nextCast.map((entry) => {
        const dropped = removedVariants.get(entry.ref);
        if (!entry.variant || !dropped?.has(entry.variant)) return entry;
        const { variant: _drop, ...rest } = entry;
        return rest;
      });
      const seen = new Set();
      const deduped = adjusted.filter((entry) => {
        const key = `${entry.ref}|${entry.variant || ''}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      if (deduped.length !== page.cast.length || JSON.stringify(deduped) !== JSON.stringify(page.cast)) changed = true;
      page.cast = deduped;
    }

    page.items = (page.items || []).map((item) => {
      if (item.type !== 'character') return item;
      if (removedCharacters.has(item.ref)) {
        if (item.ref === undefined && item.variant === undefined) return item;
        const { ref: _ref, variant: _variant, ...rest } = item;
        changed = true;
        return rest;
      }
      if (item.variant && removedVariants.get(item.ref)?.has(item.variant)) {
        const { variant: _variant, ...rest } = item;
        changed = true;
        return rest;
      }
      return item;
    });

    if (changed) {
      await savePage(dir, slug, page);
      touchedPages += 1;
    }
  }
  return {
    removedCharacters: removedCharacters.size,
    removedVariants: [...removedVariants.values()].reduce((acc, set) => acc + set.size, 0),
    pages: touchedPages,
  };
}

// ---------------------------------------------------------------- 图片

export async function saveImage(dir, slug, buffer, ext = 'png') {
  const hash = createHash('sha256').update(buffer).digest('hex');
  const target = join(imagesDir(dir, slug), `${hash}.${ext}`);
  await mkdir(imagesDir(dir, slug), { recursive: true });
  try {
    await stat(target);
  } catch {
    await writeFile(target, buffer);
  }
  return { hash, file: `${hash}.${ext}`, url: `/media/${slug}/${hash}.${ext}` };
}

export async function imageBytes(dir, slug, file) {
  return readFile(join(imagesDir(dir, slug), file));
}

export { pageSize };
