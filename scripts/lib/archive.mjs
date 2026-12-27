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
const versionsFile = (dir, slug) => join(projectDir(dir, slug), 'versions.json');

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

export async function removePage(dir, slug, ref) {
  const pageId = await resolvePageId(dir, slug, ref);
  if (!pageId) throw new Error(`找不到页面：${ref}`);
  await rm(join(pagesDir(dir, slug), `${pageId}.json`), { force: true });
  const project = await getProject(dir, slug);
  project.pages = project.pages.filter((id) => id !== pageId);
  await saveProject(dir, project);
  return { pageId };
}

/** 重排页序：传入页面 id 或序号的数组 */
export async function reorderPages(dir, slug, order) {
  const pages = await listPages(dir, slug);
  const ids = order
    .map((ref) => pages.find((p) => p.id === String(ref) || p.index === Number(ref))?.id)
    .filter(Boolean);
  const rest = pages.map((p) => p.id).filter((id) => !ids.includes(id));
  const finalOrder = [...ids, ...rest];
  let index = 1;
  for (const id of finalOrder) {
    const raw = await readJson(join(pagesDir(dir, slug), `${id}.json`), null);
    if (!raw) continue;
    if (raw.index !== index) {
      raw.index = index;
      await writeJson(join(pagesDir(dir, slug), `${id}.json`), raw);
    }
    index += 1;
  }
  const project = await getProject(dir, slug);
  project.pages = finalOrder;
  await saveProject(dir, project);
  return listPages(dir, slug);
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
  return { currentByPage, items };
}

/** 某一页当前采用的版本 id */
export function currentOf(store, pageId) {
  return store?.currentByPage?.[pageId] || '';
}

export async function addVersion(dir, slug, version) {
  const store = await getVersions(dir, slug);
  const id = `v${String(store.items.length + 1).padStart(3, '0')}`;
  const item = { id, at: now(), kind: 'render', ...version };
  store.items.push(item);
  store.currentByPage[item.page] = id;
  await writeJson(versionsFile(dir, slug), store);
  // 出图和修图都留一份可复盘的原文；其余版本只有 versions.json 里那条摘要
  if (version.promptJson || version.editPrompt) {
    await writeJson(join(projectDir(dir, slug), 'versions', `${id}.json`), {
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
      ...(version.snapref ? { snapref: version.snapref } : {}),
    });
  }
  return item;
}

export async function setCurrentVersion(dir, slug, pageId, versionId) {
  const store = await getVersions(dir, slug);
  const picked = store.items.find((v) => v.id === versionId);
  if (!picked) throw new Error(`版本不存在：${versionId}`);
  if (pageId && picked.page !== pageId) throw new Error(`版本 ${versionId} 不属于第 ${pageId} 页`);
  store.currentByPage[picked.page] = versionId;
  await writeJson(versionsFile(dir, slug), store);
  return store;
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
