// 存档与 diff 的自测：不依赖 ComfyUI。
//   node scripts/dev/test-archive.mjs

import assert from 'node:assert/strict';
import { mkdtemp, rm, access, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const exists = async (file) => {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
};

import { diffPage } from '../lib/diff.mjs';
import {
  ensureArchive,
  createProject,
  getProject,
  saveProject,
  createPage,
  getPage,
  savePage,
  listPages,
  saveImage,
  getVersions,
  currentOf,
  addVersion,
  removeVersion,
  applyVersion,
  removePage,
  pruneUnusedAssets,
  cascadeCharacterChanges,
} from '../lib/archive.mjs';
import { ensureConfig, readConfig, writeConfig } from '../lib/config.mjs';
import { normalizeCharacters } from '../../core/characters.mjs';

let passed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures.push({ name, err });
    console.error(`  ✗ ${name}\n    ${err.message}`);
  }
}

// ---------------------------------------------------------------- 纯函数

await test('diff 能认出 bbox 变化', () => {
  const before = { items: [{ type: 'panel', id: 'a', bbox: [8, 8, 760, 400], caption: 'x' }] };
  const after = { items: [{ type: 'panel', id: 'a', bbox: [8, 8, 760, 424], caption: 'x' }] };
  const ops = diffPage(before, after);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].op, 'bbox');
  assert.deepEqual(ops[0].to, [8, 8, 760, 424]);
});

await test('diff 能认出文本变化与增删', () => {
  const before = {
    items: [
      { type: 'panel', id: 'a', bbox: [0, 0, 10, 10] },
      { type: 'bubble', id: 'b', text: '旧', bbox: [0, 0, 10, 10] },
    ],
  };
  const after = {
    items: [
      { type: 'panel', id: 'a', bbox: [0, 0, 10, 10] },
      { type: 'panel', id: 'c', bbox: [0, 20, 10, 30] },
    ],
  };
  const ops = diffPage(before, after);
  assert.ok(ops.some((o) => o.op === 'add' && o.id === 'c'));
  assert.ok(ops.some((o) => o.op === 'remove' && o.id === 'b'));
});

await test('没有改动就不产生操作', () => {
  const page = { items: [{ type: 'panel', id: 'a', bbox: [0, 0, 10, 10] }] };
  assert.deepEqual(diffPage(page, JSON.parse(JSON.stringify(page))), []);
});

// ---------------------------------------------------------------- 存档

const dir = await mkdtemp(join(tmpdir(), 'moss-test-'));
const configDir = await mkdtemp(join(tmpdir(), 'moss-config-'));

await test('配置根与存档是两棵树', async () => {
  await ensureConfig(configDir);
  await ensureArchive(dir);
  const config = await readConfig(configDir);
  assert.equal(config.version, 4);
  assert.ok(config.comfy.url.startsWith('http'));
  // 存档里不应该有 config.json，也不再生成 state.json / journal.jsonl
  assert.equal(await exists(join(dir, 'config.json')), false);
  assert.equal(await exists(join(dir, 'state.json')), false);
  assert.equal(await exists(join(dir, 'journal.jsonl')), false);
});

await test('建项目 / 建页 / 页面不带 rev 字段', async () => {
  const project = await createProject(dir, { name: 'Test Book' });
  assert.equal(project.slug, 'test-book');
  const created = await createPage(dir, project.slug, { title: '第一页' });
  assert.equal(created.page.id, 'p01');
  assert.equal(created.page.index, 1);
  assert.equal('rev' in created.page, false);
  const pages = await listPages(dir, project.slug);
  assert.equal(pages.length, 1);
});

await test('保存页面返回语义 ops，不写 journal', async () => {
  const project = { slug: 'test-book' };
  const page = await getPage(dir, project.slug, 'p01');
  const saved = await savePage(dir, project.slug, { ...page, title: '改过标题' });
  assert.ok(saved.ops.some((o) => o.op === 'page' && o.field === 'title'));
  assert.equal(await exists(join(dir, 'journal.jsonl')), false);
});

await test('没有改动时返回空 ops', async () => {
  const page = await getPage(dir, 'test-book', 'p01');
  const saved = await savePage(dir, 'test-book', page);
  assert.deepEqual(saved.ops, []);
});

await test('配置写入是深合并且不丢其它键', async () => {
  const saved = await writeConfig(configDir, { defaults: { ckpt: 'x.safetensors' } });
  assert.equal(saved.defaults.ckpt, 'x.safetensors');
  // 出图参数现在全在 params 里，defaults 只剩页面级默认值
  assert.deepEqual(saved.defaults.canvas, [896, 1152]);
  assert.equal(typeof saved.params, 'object');
  assert.equal(typeof saved.comfy.url, 'string');
});

// ---------------------------------------------------------------- 删除 / 版本 / 级联

await test('删除页面：保留剩余 id、重排 index、清版本与无引用图片', async () => {
  const project = await createProject(dir, { name: 'Delete Book' });
  const p1 = await createPage(dir, project.slug, { title: '一' });
  const p2 = await createPage(dir, project.slug, { title: '二' });
  const p3 = await createPage(dir, project.slug, { title: '三' });
  const imgs = join(dir, 'projects', project.slug, 'images');
  const shared = await saveImage(dir, project.slug, Buffer.from('shared-image'));
  const unique = await saveImage(dir, project.slug, Buffer.from('unique-image'));
  const items = [{ type: 'panel', id: 'pn_test', bbox: [16, 16, 400, 400], desc: 'x' }];
  await addVersion(dir, project.slug, { page: p1.page.id, pageIndex: 1, image: shared.url, file: shared.file, items });
  const v2 = await addVersion(dir, project.slug, {
    page: p2.page.id,
    pageIndex: 2,
    image: unique.url,
    file: unique.file,
    items,
    editPrompt: 'x',
    prompt: 'p',
  });
  await addVersion(dir, project.slug, { page: p3.page.id, pageIndex: 3, image: shared.url, file: shared.file, items });
  assert.equal(await exists(join(imgs, unique.file)), true);

  const removed = await removePage(dir, project.slug, p2.page.id);
  assert.equal(removed.pageId, p2.page.id);
  assert.equal(removed.removedVersions, 1);
  assert.equal(removed.pruned.images, 1);
  assert.equal(await exists(join(imgs, unique.file)), false, '只被删页引用的图片要清掉');
  assert.equal(await exists(join(imgs, shared.file)), true, '多页共享的图片要保留');
  assert.equal(await exists(join(dir, 'projects', project.slug, 'pages', 'p02.json')), false);
  assert.equal(await exists(join(dir, 'projects', project.slug, 'versions', `${v2.id}.json`)), false, '被删页的版本快照要清掉');

  const pages = await listPages(dir, project.slug);
  assert.deepEqual(pages.map((p) => [p.id, p.index]), [['p01', 1], ['p03', 2]]);
  const savedProject = await getProject(dir, project.slug);
  assert.deepEqual(savedProject.pages, ['p01', 'p03']);
  const store = await getVersions(dir, project.slug);
  assert.equal(store.currentByPage.p02, undefined);
  assert.equal(store.items.find((v) => v.page === 'p03').pageIndex, 2);
  assert.ok(!store.items.some((v) => v.page === 'p02'));

  const next = await addVersion(dir, project.slug, { page: p1.page.id, pageIndex: 1, image: shared.url, file: shared.file });
  assert.equal(next.id, 'v004', '删页后新版本号不能复用已删除的');
  await removeVersion(dir, project.slug, p1.page.id, next.id);
  const again = await addVersion(dir, project.slug, { page: p1.page.id, pageIndex: 1, image: shared.url, file: shared.file });
  assert.equal(again.id, 'v005', '删掉最大号后也不复用');
});

await test('应用版本：只恢复 items 与当前采用图，页面 / 项目设置保持当前值', async () => {
  const project = await createProject(dir, { name: 'Apply Book' });
  project.defaults = { style: 'color', vertical: false };
  await saveProject(dir, project);
  const created = await createPage(dir, project.slug, { title: '初始' });
  const pid = created.page.id;
  const oldSaved = await savePage(dir, project.slug, {
    ...created.page,
    items: [
      { type: 'panel', id: 'pn_old', bbox: [16, 16, 400, 400], desc: 'old panel' },
      { type: 'bubble', id: 'bb_old', bbox: [40, 40, 240, 140], text: '旧台词' },
    ],
  });
  const noLayout = await addVersion(dir, project.slug, { page: pid, pageIndex: 1, image: '/media/x/old.png', file: 'old.png' });
  const withLayout = await addVersion(dir, project.slug, {
    page: pid,
    pageIndex: 1,
    image: '/media/x/layout.png',
    file: 'layout.png',
    items: oldSaved.page.items,
  });
  assert.equal(noLayout.hasLayout, undefined);
  assert.equal(withLayout.hasLayout, true);

  const currentSaved = await savePage(dir, project.slug, {
    ...oldSaved.page,
    title: '新的标题',
    style: 'mono',
    vertical: true,
    scene: 'current scene',
    cast: [{ ref: 'mei', weight: 1.25 }],
    fidelity: 0.6,
    items: [{ type: 'panel', id: 'pn_now', bbox: [32, 32, 300, 300], desc: 'now' }],
  });

  const result = await applyVersion(dir, project.slug, pid, withLayout.id);
  assert.deepEqual(result.page.items, oldSaved.page.items, 'items 恢复到版本快照');
  assert.equal(result.page.title, '新的标题');
  assert.equal(result.page.style, 'mono');
  assert.equal(result.page.vertical, true);
  assert.equal(result.page.scene, 'current scene');
  assert.deepEqual(result.page.cast, [{ ref: 'mei', weight: 1.25 }]);
  assert.equal(result.page.fidelity, 0.6);
  assert.deepEqual(result.page.size, currentSaved.page.size);
  assert.equal(currentOf(await getVersions(dir, project.slug), pid), withLayout.id);

  await assert.rejects(() => applyVersion(dir, project.slug, pid, noLayout.id), /没有保存版面快照/);
  const after = await getPage(dir, project.slug, pid);
  assert.deepEqual(after.items, oldSaved.page.items, '不能应用的版本不应改动当前页面');
  assert.equal(currentOf(await getVersions(dir, project.slug), pid), withLayout.id, '失败时不切换当前版本');
  const savedProject = await getProject(dir, project.slug);
  assert.equal(savedProject.defaults.style, 'color');
});

await test('删除版本：当前版回退、最后一张清空、共享图片保留', async () => {
  const project = await createProject(dir, { name: 'Version Book' });
  const pa = await createPage(dir, project.slug, { title: 'A' });
  const pb = await createPage(dir, project.slug, { title: 'B' });
  const shared = await saveImage(dir, project.slug, Buffer.from('version-shared'));
  const unique = await saveImage(dir, project.slug, Buffer.from('version-unique'));
  const imgs = join(dir, 'projects', project.slug, 'images');
  const items = [{ type: 'panel', id: 'pn_x', bbox: [16, 16, 400, 400] }];
  const v1 = await addVersion(dir, project.slug, { page: pa.page.id, pageIndex: 1, image: shared.url, file: shared.file, items });
  const v2 = await addVersion(dir, project.slug, {
    page: pa.page.id,
    pageIndex: 1,
    image: unique.url,
    file: unique.file,
    items,
    editPrompt: '改',
    prompt: 'p',
  });
  await addVersion(dir, project.slug, { page: pb.page.id, pageIndex: 2, image: shared.url, file: shared.file, items });
  assert.equal(currentOf(await getVersions(dir, project.slug), pa.page.id), v2.id);
  assert.equal(await exists(join(dir, 'projects', project.slug, 'versions', `${v2.id}.json`)), true);

  const r1 = await removeVersion(dir, project.slug, pa.page.id, v2.id);
  assert.equal(r1.pruned.images, 1);
  assert.equal(r1.pruned.snapshots, 1);
  assert.equal(await exists(join(imgs, unique.file)), false);
  assert.equal(await exists(join(imgs, shared.file)), true, '另一页还引用着共享图');
  assert.equal(currentOf(await getVersions(dir, project.slug), pa.page.id), v1.id, '当前版回退到最新剩余版本');
  assert.equal(await exists(join(dir, 'projects', project.slug, 'versions', `${v2.id}.json`)), false);

  await removeVersion(dir, project.slug, pa.page.id, v1.id);
  assert.equal(currentOf(await getVersions(dir, project.slug), pa.page.id), '');
  assert.equal(await exists(join(imgs, shared.file)), true, 'B 页版本还引用着它');
  const removedPage = await removePage(dir, project.slug, pb.page.id);
  assert.equal(removedPage.pruned.images, 1);
  assert.equal(await exists(join(imgs, shared.file)), false, '最后一个引用删掉后清掉');
});

await test('资源清理：参考图与版本引用都算引用，无引用才删', async () => {
  const project = await createProject(dir, { name: 'Prune Book' });
  const created = await createPage(dir, project.slug, { title: '一' });
  const refImg = await saveImage(dir, project.slug, Buffer.from('prune-ref'));
  const versionImg = await saveImage(dir, project.slug, Buffer.from('prune-version'));
  const overlayImg = await saveImage(dir, project.slug, Buffer.from('prune-overlay'));
  const imgs = join(dir, 'projects', project.slug, 'images');
  project.characters = normalizeCharacters([
    { id: 'rin', name: 'RIN', look: 'look', ref: { file: refImg.file, source: 'uploaded' } },
  ]);
  await saveProject(dir, project);
  const version = await addVersion(dir, project.slug, {
    page: created.page.id,
    pageIndex: 1,
    image: versionImg.url,
    file: versionImg.file,
    overlay: overlayImg.url,
    items: [{ type: 'panel', id: 'pn_p', bbox: [16, 16, 400, 400] }],
  });
  await writeFile(join(dir, 'projects', project.slug, 'versions', 'v999.json'), '{}');

  const keep = await pruneUnusedAssets(dir, project.slug);
  assert.equal(keep.images, 0);
  assert.equal(keep.snapshots, 1, '孤立快照要清掉');
  assert.equal(await exists(join(imgs, refImg.file)), true);
  assert.equal(await exists(join(imgs, versionImg.file)), true);
  assert.equal(await exists(join(imgs, overlayImg.file)), true);

  project.characters = [];
  await saveProject(dir, project);
  const noRef = await pruneUnusedAssets(dir, project.slug);
  assert.equal(noRef.images, 1);
  assert.equal(await exists(join(imgs, refImg.file)), false);

  await removeVersion(dir, project.slug, created.page.id, version.id);
  assert.equal(await exists(join(imgs, versionImg.file)), false);
  assert.equal(await exists(join(imgs, overlayImg.file)), false);
});

await test('角色 / 变种删除级联清理页面引用，保留 character 框版面', async () => {
  const project = await createProject(dir, { name: 'Cast Book' });
  project.characters = normalizeCharacters([
    {
      id: 'rin',
      name: 'RIN',
      look: 'look rin',
      variants: [
        { id: 'coat', name: 'COAT', look: 'coat look' },
        { id: 'nude', name: 'NUDE', look: 'nude look' },
      ],
    },
    { id: 'mei', name: 'MEI', look: 'look mei' },
  ]);
  await saveProject(dir, project);
  const created = await createPage(dir, project.slug, { title: '一' });
  const saved = await savePage(dir, project.slug, {
    ...created.page,
    cast: [
      { ref: 'rin', variant: 'coat', weight: 1.1 },
      { ref: 'rin', variant: 'nude' },
      { ref: 'mei' },
    ],
    items: [
      { type: 'panel', id: 'pn_1', bbox: [16, 16, 400, 400] },
      { type: 'character', id: 'ch_rin', ref: 'rin', variant: 'coat', bbox: [40, 900, 300, 1240], desc: 'rin' },
      { type: 'character', id: 'ch_mei', ref: 'mei', bbox: [60, 920, 320, 1260], desc: 'mei' },
    ],
  });
  assert.equal(saved.page.cast.length, 3);

  const before1 = normalizeCharacters(project.characters);
  const after1 = before1.filter((char) => char.id !== 'mei');
  project.characters = after1;
  await saveProject(dir, project);
  const cascade1 = await cascadeCharacterChanges(dir, project.slug, before1, after1);
  assert.equal(cascade1.removedCharacters, 1);
  assert.equal(cascade1.pages, 1);
  let page = await getPage(dir, project.slug, created.page.id);
  assert.deepEqual(page.cast.map((e) => [e.ref, e.variant || '']), [['rin', 'coat'], ['rin', 'nude']]);
  const meiItem = page.items.find((it) => it.id === 'ch_mei');
  assert.equal(meiItem.type, 'character');
  assert.deepEqual(meiItem.bbox, [60, 920, 320, 1260]);
  assert.equal(meiItem.desc, 'mei');
  assert.equal('ref' in meiItem, false);

  const before2 = normalizeCharacters(project.characters);
  const after2 = normalizeCharacters(
    before2.map((char) => (char.id === 'rin'
      ? { ...char, variants: (char.variants || []).filter((variant) => variant.id !== 'coat') }
      : char))
  );
  project.characters = after2;
  await saveProject(dir, project);
  const cascade2 = await cascadeCharacterChanges(dir, project.slug, before2, after2);
  assert.equal(cascade2.removedVariants, 1);
  page = await getPage(dir, project.slug, created.page.id);
  assert.deepEqual(page.cast.filter((e) => e.ref === 'rin'), [{ ref: 'rin', weight: 1.1 }, { ref: 'rin', variant: 'nude' }]);
  const rinItem = page.items.find((it) => it.id === 'ch_rin');
  assert.equal(rinItem.ref, 'rin');
  assert.equal('variant' in rinItem, false);
  assert.deepEqual(rinItem.bbox, [40, 900, 300, 1240]);
});

// ---------------------------------------------------------------- 汇总

await rm(dir, { recursive: true, force: true });
await rm(configDir, { recursive: true, force: true });

console.log(`\n${passed} 通过，${failures.length} 失败`);
if (failures.length) {
  for (const { name, err } of failures) console.error(`- ${name}: ${err.stack || err.message}`);
  process.exitCode = 1;
}
