// 人物参考（SnapRef）的自测：不依赖 ComfyUI。
//   node scripts/dev/test-snapref.mjs

import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { normalizeCharacters, normalizeCast } from '../../core/characters.mjs';
import { normalizePage } from '../../core/manga-doc.mjs';
import { planPageReferences, isSnaprefAutoParam } from '../../core/references.mjs';
import { buildReferenceSheet, sanitizeColorWords } from '../../core/refsheet.mjs';
import { checkWorkflow, saveWorkflow } from '../lib/workflow.mjs';
import { prepareRender } from '../lib/render.mjs';
import { prepareReferenceSheet } from '../lib/refsheet.mjs';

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

const char = {
  id: 'rin',
  name: 'CHARACTER ONE - RIN',
  look: 'long dark purple hair, amber eyes, pale skin',
  ref: { file: 'C:\\tmp\\base.png', body: 'nude', source: 'generated', seed: 1, derived: true, bogus: 'x' },
  variants: [
    {
      id: 'coat',
      name: 'WINTER COAT',
      look: 'a dark green coat and brown boots',
      ref: { file: 'C:/tmp/variant.png', source: 'generated', seed: 2 },
    },
    { id: 'plain', name: 'PLAIN', look: 'a plain white dress' },
  ],
};

await test('角色清洗保留 ref，丢弃 tag 字段，参考图元数据只留合法字段', () => {
  const [clean] = normalizeCharacters([{ ...char, tag: 'togawa sakiko from bang dream' }]);
  assert.equal(clean.tag, undefined);
  assert.equal(clean.ref.file, 'base.png');
  assert.equal(clean.ref.body, undefined);
  assert.equal(clean.ref.seed, 1);
  assert.equal(clean.ref.derived, undefined);
  assert.equal(clean.ref.bogus, undefined);
  assert.equal(clean.variants[0].ref.file, 'variant.png');
  assert.equal(clean.variants[0].ref.fromBase, undefined);
  assert.equal(clean.variants[1].ref, undefined);
});

await test('角色 / 变种清洗保留 refPrompt，空值丢弃，look 不变', () => {
  const [clean] = normalizeCharacters([
    {
      ...char,
      refPrompt: '  custom base prompt  ',
      variants: [
        { ...char.variants[0], refPrompt: '  custom variant prompt  ' },
        { id: 'plain', name: 'PLAIN', look: 'a plain white dress', refPrompt: '   ' },
      ],
    },
  ]);
  assert.equal(clean.refPrompt, 'custom base prompt');
  assert.equal(clean.look, char.look);
  assert.equal(clean.variants[0].refPrompt, 'custom variant prompt');
  assert.equal('refPrompt' in clean.variants[1], false);
});

await test('自定义参考图提示词整段覆盖模板，不拼 look / 不追加 completely nude / 不替换颜色词', () => {
  const custom = 'full body, dark green coat, plain white background, one character';
  const sheet = buildReferenceSheet({ character: char, style: 'mono', customPrompt: `  ${custom}  ` });
  assert.equal(sheet.custom, true);
  assert.equal(sheet.json, custom);
  assert.equal(sheet.doc, null);
  assert.equal(sheet.size[0], 1248);
  assert.equal(sheet.size[1], 832);
  assert.ok(!/purple hair/i.test(sheet.json));
  assert.ok(!/completely nude/i.test(sheet.json));
  assert.ok(/dark green coat/.test(sheet.json), '自定义提示词不做 mono 颜色词转换');

  const blank = buildReferenceSheet({ character: char, style: 'color', customPrompt: '   ' });
  assert.equal(blank.custom, false);
  assert.ok(blank.doc && blank.doc.items.length === 4);
  assert.ok(/completely nude/i.test(blank.json));
});

await test('黑白参考图把颜色词换成明度词，彩色保留原词', () => {
  assert.equal(sanitizeColorWords('dark green coat, amber eyes, pale skin'), 'dark coat, light eyes, pale skin');
  const mono = buildReferenceSheet({ character: char, variant: char.variants[0], style: 'mono' });
  assert.equal(mono.doc.items.length, 4);
  assert.equal(mono.doc.summary.canvas, 'single');
  assert.ok(/ZERO COLOUR/i.test(mono.doc.summary.caption));
  assert.ok(!/green|brown|purple|amber/i.test(mono.json), mono.json);
  const color = buildReferenceSheet({ character: char, variant: char.variants[0], style: 'color' });
  assert.ok(/dark green coat/i.test(color.json));
  assert.ok(/FULL COLOUR/i.test(color.doc.summary.caption));
  const [w, h] = mono.size;
  assert.equal(w, 1248);
  assert.equal(h, 832);
  assert.ok(w * h >= 1000000);
  for (const item of mono.doc.items) {
    const [ymin, xmin, ymax, xmax] = item.bbox;
    assert.ok(ymin >= -h / 2 && ymax <= h / 2 && xmin >= -w / 2 && xmax <= w / 2, JSON.stringify(item.bbox));
  }
});

await test('基础图自动拼 completely nude，变种图不拼', () => {
  const base = buildReferenceSheet({ character: char, style: 'mono' });
  assert.ok(/\bcompletely nude\b/i.test(base.json));
  assert.equal(base.body, undefined);
  const variant = buildReferenceSheet({ character: char, variant: char.variants[0], style: 'color' });
  assert.ok(!/\bnude\b/i.test(variant.json));
  assert.equal(variant.body, undefined);
  assert.ok(/dark purple hair/i.test(variant.json) && /dark green coat/i.test(variant.json));
});

const project = {
  slug: 'test',
  useRefs: true,
  characters: normalizeCharacters([char]),
};
const item = (id, variant = '') => ({ type: 'character', id, ref: 'rin', variant, bbox: [0, 0, 100, 100] });

await test('单人页：变种有参考图用变种图', () => {
  const plan = planPageReferences({ page: { items: [item('c1', 'coat')], cast: [{ ref: 'rin', variant: 'coat' }] }, project });
  assert.equal(plan.enabled, true);
  assert.equal(plan.multiCharacter, false);
  assert.equal(plan.refs.length, 1);
  assert.equal(plan.refs[0].from, 'variant');
  assert.equal(plan.refs[0].file, 'variant.png');
  assert.equal(plan.values.enable_snapref, true);
  assert.equal(plan.values.multi_character, false);
  assert.equal(plan.values.reference_1, 'moss_ref/variant.png');
  assert.equal(plan.values.reference_2, 'none');
});

await test('变种没有自己的参考图时回退基础图', () => {
  const plan = planPageReferences({ page: { items: [item('c1', 'plain')], cast: [{ ref: 'rin', variant: 'plain' }] }, project });
  assert.equal(plan.enabled, true);
  assert.equal(plan.refs[0].from, 'base');
  assert.equal(plan.refs[0].file, 'base.png');
});

await test('同一角色同页多个变种：不同参考图各占槽位，同一张图不重复占槽', () => {
  const plan = planPageReferences({
    page: { items: [item('c1', 'coat'), item('c2', 'plain')], cast: [{ ref: 'rin', variant: 'coat' }, { ref: 'rin', variant: 'plain' }] },
    project,
  });
  assert.equal(plan.enabled, true);
  assert.equal(plan.refs.length, 2);
  assert.equal(plan.refs[0].variantId, 'coat');
  assert.equal(plan.refs[0].file, 'variant.png');
  assert.equal(plan.refs[1].variantId, 'plain');
  assert.equal(plan.refs[1].file, 'base.png');
  assert.ok(!plan.warnings.some((w) => w.code === 'character.ref.multiVariant'));

  const sameFile = planPageReferences({
    page: { cast: [{ ref: 'rin' }, { ref: 'rin', variant: 'plain' }] },
    project,
  });
  assert.equal(sameFile.refs.length, 1, '两个变种都回退基础图时只放一张参考图');
});

await test('无参考图角色 / 关闭开关 / --no-ref', () => {
  const noRefProject = {
    slug: 'x',
    useRefs: true,
    characters: [{ id: 'kai', name: 'CHARACTER TWO - KAI', look: 'short black hair' }],
  };
  const none = planPageReferences({ page: { items: [{ type: 'character', id: 'c1', ref: 'kai' }], cast: [{ ref: 'kai' }] }, project: noRefProject });
  assert.equal(none.enabled, false);
  assert.equal(none.values.enable_snapref, false);
  assert.ok(none.warnings.some((w) => w.code === 'character.ref.missing'));

  const off = planPageReferences({ page: { items: [item('c1', 'coat')], cast: [{ ref: 'rin', variant: 'coat' }] }, project: { ...project, useRefs: false } });
  assert.equal(off.enabled, false);
  const flag = planPageReferences({ page: { items: [item('c1', 'coat')], cast: [{ ref: 'rin', variant: 'coat' }] }, project, opts: { 'no-ref': true } });
  assert.equal(flag.enabled, false);
});

await test('页面 cast 独立于角色框：没有 character 框也能带参考图', () => {
  const plan = planPageReferences({ page: { items: [], cast: [{ ref: 'rin', variant: 'coat' }] }, project });
  assert.equal(plan.enabled, true);
  assert.equal(plan.refs.length, 1);
  assert.equal(plan.refs[0].file, 'variant.png');
  const emptyCast = planPageReferences({ page: { items: [item('c1', 'coat')], cast: [] }, project });
  assert.equal(emptyCast.enabled, false, '有 cast 字段时只认 cast，不再跟角色框绑定');
  const legacyPage = planPageReferences({ page: { items: [item('c1', 'coat')] }, project });
  assert.equal(legacyPage.enabled, false, '没有 cast 字段也不从角色框推导（不兼容旧数据）');
});

await test('多个角色：multi_character=true、按出场顺序占槽位', () => {
  const two = {
    slug: 'x',
    useRefs: true,
    characters: normalizeCharacters([
      char,
      { id: 'kai', name: 'CHARACTER TWO - KAI', look: 'black hair', ref: { file: 'kai.png', body: 'nude' } },
    ]),
  };
  const plan = planPageReferences({
    page: {
      items: [{ type: 'character', id: 'c1', ref: 'rin', variant: 'plain' }, { type: 'character', id: 'c2', ref: 'kai' }],
      cast: [{ ref: 'rin', variant: 'plain' }, { ref: 'kai' }],
    },
    project: two,
  });
  assert.equal(plan.enabled, true);
  assert.equal(plan.multiCharacter, true);
  assert.equal(plan.values.multi_character, true);
  assert.deepEqual(
    plan.refs.map((r) => [r.slot, r.charId, r.file]),
    [
      [1, 'rin', 'base.png'],
      [2, 'kai', 'kai.png'],
    ]
  );
  assert.equal(plan.values.mix_roles, 'char,char,style,style,style,style,style,style');
});

await test('本页角色权重：cast 覆盖 > 参考图默认 > 1，范围 0–2', () => {
  assert.deepEqual(normalizeCast([{ ref: 'rin', weight: 1.234 }, { ref: 'kai', weight: 9 }, { ref: 'mei', weight: -3 }, { ref: 'jun', weight: 'x' }]), [
    { ref: 'rin', weight: 1.23 },
    { ref: 'kai', weight: 2 },
    { ref: 'mei', weight: 0 },
    { ref: 'jun' },
  ]);

  const override = planPageReferences({
    page: { cast: [{ ref: 'rin', variant: 'coat', weight: 1.35 }] },
    project,
  });
  assert.equal(override.values.weight_1, 1.35);
  assert.equal(override.snapshot.refs[0].weight, 1.35);

  const zero = planPageReferences({
    page: { cast: [{ ref: 'rin', variant: 'coat', weight: 0 }] },
    project,
  });
  assert.equal(zero.values.weight_1, 0, '0 是有效权重，不能回退默认');

  const weighted = {
    ...project,
    characters: normalizeCharacters([
      {
        ...char,
        variants: [
          { ...char.variants[0], ref: { ...char.variants[0].ref, weight: 0.6 } },
          char.variants[1],
        ],
      },
    ]),
  };
  const inherited = planPageReferences({
    page: { cast: [{ ref: 'rin', variant: 'coat' }] },
    project: weighted,
  });
  assert.equal(inherited.values.weight_1, 0.6);
  const plain = planPageReferences({
    page: { cast: [{ ref: 'rin', variant: 'plain' }] },
    project: weighted,
  });
  assert.equal(plain.values.weight_1, 1);
});

await test('页面 fidelity：覆盖项目 / 全局，未设置不注入', () => {
  const page = { cast: [{ ref: 'rin', variant: 'coat' }], fidelity: 0.92 };
  const plan = planPageReferences({ page, project });
  assert.equal(plan.values.fidelity, 0.92);
  assert.equal(planPageReferences({ page: { ...page, fidelity: 5 }, project }).values.fidelity, 1);
  assert.equal(planPageReferences({ page: { ...page, fidelity: -1 }, project }).values.fidelity, 0);
  assert.equal('fidelity' in planPageReferences({ page: { cast: [{ ref: 'rin', variant: 'coat' }] }, project }).values, false);

  const noRef = planPageReferences({
    page: { cast: [{ ref: 'kai' }], fidelity: 0.9 },
    project: { ...project, characters: [...project.characters, { id: 'kai', name: 'K', look: 'black hair' }] },
  });
  assert.equal(noRef.enabled, false);
  assert.equal('fidelity' in noRef.values, false);

  const web = normalizePage({ fidelity: 0.9, cast: [{ ref: 'rin', weight: 1.2 }] });
  assert.equal(web.fidelity, 0.9);
  assert.deepEqual(web.cast, [{ ref: 'rin', weight: 1.2 }]);
  const bad = normalizePage({ fidelity: 'oops' });
  assert.equal('fidelity' in bad, false);
});

await test('自动占位符识别', () => {
  assert.equal(isSnaprefAutoParam('reference_3'), true);
  assert.equal(isSnaprefAutoParam('weight_8'), true);
  assert.equal(isSnaprefAutoParam('enable_snapref'), true);
  assert.equal(isSnaprefAutoParam('fidelity'), false);
  assert.equal(isSnaprefAutoParam('reference_9'), false);
});

await test('checkWorkflow 认出示例 SnapRef 工作流', async () => {
  const raw = await readFile('examples/workflows/MOSS_IMAGE_SNAPREF_API.json', 'utf8');
  const meta = checkWorkflow(raw);
  assert.equal(meta.ok, true, meta.missing.join(','));
  assert.equal(meta.snapref, true);
  assert.ok(meta.params.some((p) => p.name === 'enable_snapref'));
  const normal = checkWorkflow(
    JSON.stringify({ 1: { class_type: 'X', inputs: { text: '{{prompt}}', width: '{{width}}', height: '{{height}}', seed: '{{seed}}' } } })
  );
  assert.equal(normal.ok, true);
  assert.equal(normal.snapref, false);
});

const configDir = await mkdtemp(join(tmpdir(), 'moss-snapref-config-'));
const normalRaw = JSON.stringify({
  1: { class_type: 'X', inputs: { text: '{{prompt}}', width: '{{width}}', height: '{{height}}', seed: '{{seed}}' } },
});
await writeFile(join(configDir, 'workflows', 'normal.json'), normalRaw, { encoding: 'utf8', flag: 'w' }).catch(async () => {
  const { mkdir } = await import('node:fs/promises');
  await mkdir(join(configDir, 'workflows'), { recursive: true });
  await writeFile(join(configDir, 'workflows', 'normal.json'), normalRaw, 'utf8');
});
await saveWorkflow(configDir, 'examples/workflows/MOSS_IMAGE_SNAPREF_API.json', 'snapref.json');

await test('prepareReferenceSheet：refPrompt 基础图 / 变种图行为', async () => {
  const config = { workflow: { name: 'normal.json' }, snapref: { name: 'snapref.json' }, params: {} };
  const baseProject = { slug: 't', defaults: { style: 'color' }, characters: [] };
  const baseChar = { id: 'rin', name: 'CHARACTER ONE - RIN', look: 'long dark purple hair, amber eyes', refPrompt: 'custom base prompt' };

  const basePrep = await prepareReferenceSheet({ configDir, config, project: baseProject, character: baseChar, variant: null, seed: 42 });
  assert.equal(basePrep.promptMode, 'custom');
  assert.equal(basePrep.values.prompt, 'custom base prompt');
  assert.equal(basePrep.workflow, 'normal.json');
  assert.equal(basePrep.derived, false);
  assert.ok(!basePrep.values.enable_snapref);

  const charWithBase = { ...baseChar, ref: { file: 'base.png' } };
  const variant = { id: 'school', name: 'SCHOOL', look: 'school uniform', refPrompt: 'custom variant prompt' };
  const varPrep = await prepareReferenceSheet({ configDir, config, project: baseProject, character: charWithBase, variant, seed: 42 });
  assert.equal(varPrep.promptMode, 'custom');
  assert.equal(varPrep.values.prompt, 'custom variant prompt');
  assert.equal(varPrep.workflow, 'snapref.json');
  assert.equal(varPrep.values.enable_snapref, true);
  assert.equal(varPrep.values.reference_1, 'moss_ref/base.png');

  const plainVariantPrep = await prepareReferenceSheet({
    configDir,
    config,
    project: baseProject,
    character: charWithBase,
    variant: { ...variant, refPrompt: '   ' },
    seed: 42,
  });
  assert.equal(plainVariantPrep.promptMode, 'template');
  assert.ok(plainVariantPrep.values.prompt.includes('long dark purple hair'));
  assert.ok(plainVariantPrep.values.prompt.includes('school uniform'));
  assert.ok(!plainVariantPrep.values.prompt.includes('custom base prompt'));
});

const mkPage = (items, cast = []) => ({
  id: 'p01',
  index: 1,
  title: 't',
  version: 2,
  size: [768, 1280],
  style: 'mono',
  vertical: true,
  scene: '',
  cast,
  items: [
    { type: 'panel', id: 'pn1', bbox: [8, 8, 760, 1272], shape: 'rect', frame: 'border', camera: 'medium', desc: 'PANEL ONE background' },
    ...items,
  ],
});

await test('prepareRender：有参考图自动切 SnapRef 工作流并填占位符', async () => {
  const config = { workflow: { name: 'normal.json' }, snapref: { name: 'snapref.json' }, params: {} };
  const page = mkPage(
    [{ type: 'character', id: 'c1', ref: 'rin', variant: 'coat', bbox: [10, 10, 300, 600], desc: 'CHARACTER ONE - RIN, standing' }],
    [{ ref: 'rin', variant: 'coat' }]
  );
  const prepared = await prepareRender({ dir: configDir, configDir, project, page, config, opts: {} });
  assert.equal(prepared.ok, true, prepared.error);
  assert.equal(prepared.workflow, 'snapref.json');
  assert.equal(prepared.snapref.enabled, true);
  assert.equal(prepared.values.enable_snapref, true);
  assert.equal(prepared.graph['179'].inputs.reference_1, 'moss_ref/variant.png');
  assert.equal(prepared.graph['181'].inputs.switch, true);
  assert.deepEqual(prepared.uploads.map((u) => u.file), ['variant.png']);

  // 页面权重 / fidelity 会覆盖项目与全局设置并进入版本快照
  const tunedPage = {
    ...page,
    fidelity: 0.93,
    cast: [{ ref: 'rin', variant: 'coat', weight: 1.4 }],
  };
  const tunedConfig = { ...config, params: { fidelity: 0.7 } };
  const tunedProject = { ...project, params: { fidelity: 0.6 } };
  const tuned = await prepareRender({ dir: configDir, configDir, project: tunedProject, page: tunedPage, config: tunedConfig, opts: {} });
  assert.equal(tuned.ok, true, tuned.error);
  assert.equal(tuned.values.fidelity, 0.93);
  assert.equal(tuned.graph['179'].inputs.fidelity, 0.93);
  assert.equal(tuned.graph['179'].inputs.weight_1, 1.4);
  assert.equal(tuned.snapref.fidelity, 0.93);
  assert.equal(tuned.snapref.refs[0].weight, 1.4);

  const inherited = await prepareRender({ dir: configDir, configDir, project: tunedProject, page, config: tunedConfig, opts: {} });
  assert.equal(inherited.ok, true, inherited.error);
  assert.equal(inherited.values.fidelity, 0.6, '页面没设时跟随项目设置');
  assert.equal(inherited.snapref.fidelity, 0.6);
});

await test('prepareRender：一次返回全部校验错误', async () => {
  const emptyPage = {
    id: 'p01',
    index: 1,
    version: 2,
    size: [768, 1280],
    style: 'mono',
    vertical: true,
    scene: '',
    cast: [],
    items: [],
  };
  const prepared = await prepareRender({
    dir: configDir,
    configDir,
    project,
    page: emptyPage,
    config: { workflow: { name: 'normal.json' }, params: {} },
    opts: {},
  });
  assert.equal(prepared.ok, false);
  assert.ok(Array.isArray(prepared.errors) && prepared.errors.length >= 2);
  assert.ok(prepared.errors.every((err) => prepared.error.includes(err.message)));
});

await test('prepareRender：无参考图用普通工作流 / --no-ref 回退 / 缺 SnapRef 工作流给安装提示', async () => {
  const config = { workflow: { name: 'normal.json' }, snapref: { name: 'snapref.json' }, params: {} };
  const noRefPage = mkPage(
    [{ type: 'character', id: 'c1', ref: 'kai', bbox: [10, 10, 300, 600], desc: 'CHARACTER TWO - KAI, standing' }],
    [{ ref: 'kai' }]
  );
  const kaiProject = { ...project, characters: [...project.characters, { id: 'kai', name: 'CHARACTER TWO - KAI', look: 'black hair' }] };
  const plain = await prepareRender({ dir: configDir, configDir, project: kaiProject, page: noRefPage, config, opts: {} });
  assert.equal(plain.workflow, 'normal.json');
  assert.equal(plain.snapref.enabled, false);

  const refPage = mkPage([item('c1', 'coat')], [{ ref: 'rin', variant: 'coat' }]);
  const noRefFlag = await prepareRender({ dir: configDir, configDir, project, page: refPage, config, opts: { 'no-ref': true } });
  assert.equal(noRefFlag.workflow, 'normal.json');

  const missing = await prepareRender({
    dir: configDir,
    configDir,
    project,
    page: refPage,
    config: { workflow: { name: 'normal.json' }, snapref: { name: '' }, params: {} },
    opts: {},
  });
  assert.equal(missing.ok, false);
  assert.ok(/SnapRef/.test(missing.error) && /hf-mirror/.test(missing.error));
});

await rm(configDir, { recursive: true, force: true });

console.log(`\n${passed} 通过，${failures.length} 失败`);
if (failures.length) {
  for (const { name, err } of failures) console.error(`- ${name}: ${err.stack || err.message}`);
  process.exitCode = 1;
}
