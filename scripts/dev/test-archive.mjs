// 存档与 diff 的自测：不依赖 ComfyUI。
//   node scripts/dev/test-archive.mjs

import assert from 'node:assert/strict';
import { mkdtemp, rm, access } from 'node:fs/promises';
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
  createPage,
  getPage,
  savePage,
  listPages,
  changes,
  ack,
  readJournal,
  readState,
} from '../lib/archive.mjs';
import { ensureConfig, readConfig, writeConfig } from '../lib/config.mjs';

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
  const state = await readState(dir);
  assert.equal(state.ackedAt, '');
  assert.equal('rev' in state, false);
  // 存档里不应该有 config.json
  assert.equal(await exists(join(dir, 'config.json')), false);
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

await test('保存页面会记 journal', async () => {
  const project = { slug: 'test-book' };
  const page = await getPage(dir, project.slug, 'p01');
  const before = (await readJournal(dir)).length;
  const saved = await savePage(dir, project.slug, { ...page, title: '改过标题' }, { actor: 'test' });
  assert.ok(saved.ops.some((o) => o.op === 'page' && o.field === 'title'));
  const journal = await readJournal(dir);
  assert.equal(journal.length, before + 1);
  assert.equal(journal.at(-1).actor, 'test');
  assert.equal(typeof journal.at(-1).at, 'string');
  assert.equal('rev' in journal.at(-1), false);
});

await test('没有改动时不记 journal', async () => {
  const page = await getPage(dir, 'test-book', 'p01');
  const before = (await readJournal(dir)).length;
  const saved = await savePage(dir, 'test-book', page);
  assert.deepEqual(saved.ops, []);
  assert.equal((await readJournal(dir)).length, before);
});

await test('changes 按页聚合，ack 之后清空', async () => {
  await ack(dir);
  const page = await getPage(dir, 'test-book', 'p01');
  await savePage(dir, 'test-book', { ...page, note: '加一句备注' });
  const diff = await changes(dir);
  assert.equal(diff.pages.length, 1);
  assert.equal(diff.pages[0].page, 'p01');
  assert.ok(diff.pages[0].ops.length >= 1);
  assert.ok(diff.since && diff.since < diff.to);
  await ack(dir);
  const after = await changes(dir);
  assert.equal(after.pages.length, 0);
});

await test('配置写入是深合并且不丢其它键', async () => {
  const saved = await writeConfig(configDir, { defaults: { ckpt: 'x.safetensors' } });
  assert.equal(saved.defaults.ckpt, 'x.safetensors');
  // 出图参数现在全在 params 里，defaults 只剩页面级默认值
  assert.deepEqual(saved.defaults.canvas, [896, 1152]);
  assert.equal(typeof saved.params, 'object');
  assert.equal(typeof saved.comfy.url, 'string');
});

// ---------------------------------------------------------------- 汇总

await rm(dir, { recursive: true, force: true });
await rm(configDir, { recursive: true, force: true });

console.log(`\n${passed} 通过，${failures.length} 失败`);
if (failures.length) {
  for (const { name, err } of failures) console.error(`- ${name}: ${err.stack || err.message}`);
  process.exitCode = 1;
}
