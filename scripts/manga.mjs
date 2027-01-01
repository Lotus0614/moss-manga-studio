#!/usr/bin/env node
// moss-manga CLI —— Agent 操作漫画存档的唯一入口。
//
//   node scripts/manga.mjs doctor
//   node scripts/manga.mjs page show --page 1 --summary
//
// 所有命令都支持 --json，输出稳定的结构化结果；默认输出给人看的紧凑文本。

import { spawn } from 'node:child_process';
import { readFile, writeFile, rm, mkdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ROOT,
  resolveConfigDir,
  resolveArchiveDir,
  ensureConfig,
  readConfig,
  writeConfig,
  getPath,
  setPath,
} from './lib/config.mjs';
import {
  ensureArchive,
  listProjects,
  getProject,
  createProject,
  saveProject,
  removeProject,
  listPages,
  getPage,
  savePage,
  createPage,
  removePage,
  getVersions,
  currentOf,
  applyVersion,
  removeVersion,
  pruneUnusedAssets,
  cascadeCharacterChanges,
  imageBytes,
} from './lib/archive.mjs';
import { listWorkflows, readWorkflow, saveWorkflow, checkWorkflow } from './lib/workflow.mjs';
import { ComfyClient } from './lib/comfy.mjs';
import { prepareRender, renderPage } from './lib/render.mjs';
import { prepareEdit, fillEdit, editPage, sourceVersion } from './lib/edit.mjs';
import { resolveBoxMarks, drawEditBoxesOverlay, drawPageBoxesOverlay } from './lib/box-overlay.mjs';
import { generateReferenceSheet, attachReferenceUpload, clearReference } from './lib/refsheet.mjs';
import { createReporter } from './lib/reporter.mjs';
import { checkUpdate, describeUpdate } from './lib/update.mjs';
import { compilePage } from '../core/compile.mjs';
import { diffPage, describeOp } from './lib/diff.mjs';
import { createItem } from '../core/manga-doc.mjs';
import {
  normalizeCharacters,
  normalizeVariants,
  normalizeCast,
  normalizeCastWeight,
  variantsOf,
  castOfPage,
  cleanCharacterId,
} from '../core/characters.mjs';
import { SNAPREF_INSTALL_URL } from '../core/references.mjs';
import { pageOutline, projectOutline, warningsText, table } from './lib/format.mjs';
import { pageField, optionsOf } from '../config/manga.mjs';

const HERE = import.meta.dirname;
const SERVER = resolve(HERE, '..', 'server.mjs');
// 版本号只在 package.json 里写一次：更新检查就是拿它跟远端的 package.json 比
const VERSION = (() => {
  try {
    return JSON.parse(readFileSync(join(HERE, '..', 'package.json'), 'utf8')).version || '0.0.0';
  } catch {
    return '0.0.0';
  }
})();

// ---------------------------------------------------------------- 参数解析

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const body = arg.slice(2);
    const eq = body.indexOf('=');
    let key;
    let value;
    let consumedNext = false;
    if (eq >= 0) {
      key = body.slice(0, eq);
      value = body.slice(eq + 1);
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      key = body;
      value = argv[i + 1];
      consumedNext = true;
    } else {
      key = body;
      value = true;
    }
    // --box / --rect 支持重复传多次，聚合成数组；其余参数保持覆盖行为不变
    if (key === 'box' || key === 'rect') {
      if (flags[key] === undefined) flags[key] = [value];
      else flags[key].push(value);
    } else {
      flags[key] = value;
    }
    if (consumedNext) i += 1;
  }
  return { positional, flags };
}

const { positional, flags } = parseArgs(process.argv.slice(2));
const command = positional[0] || 'help';
const JSON_MODE = Boolean(flags.json);
// `project set --config '{...}'` 是工作流参数；全局 `--config <路径>` 是配置根
const projectSetConfigArg =
  command === 'project' &&
  positional[1] === 'set' &&
  typeof flags.config === 'string' &&
  /^\s*\{/.test(flags.config)
    ? flags.config
    : undefined;
const CONFIG_DIR = resolveConfigDir(projectSetConfigArg ? undefined : flags.config);
const CONFIG = await readConfig(CONFIG_DIR);
const DIR = resolveArchiveDir(CONFIG, flags.dir || flags.archive);

function out(payload, human) {
  if (JSON_MODE) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    process.stdout.write(`${human ?? ''}\n`);
  }
}

function fail(message, code = 'error') {
  if (JSON_MODE) process.stdout.write(`${JSON.stringify({ ok: false, code, error: message }, null, 2)}\n`);
  else process.stderr.write(`错误：${message}\n`);
  process.exit(1);
}

// ---------------------------------------------------------------- 通用解析

const STYLE_VALUES = optionsOf(pageField('style')).map((option) => option.value);

function readStyleFlag(raw, fallback) {
  if (raw === undefined) return fallback;
  if (raw === true || raw === '') fail(`--style 需要一个值：${STYLE_VALUES.join(' / ')}`);
  const style = String(raw).trim().toLowerCase();
  if (!STYLE_VALUES.includes(style)) fail(`不认识的画风「${raw}」，可用值：${STYLE_VALUES.join(' / ')}`);
  return style;
}

function parseRelaxedParams(text, originalError) {
  const source = String(text || '').trim();
  if (!source.startsWith('{') || !source.endsWith('}')) {
    fail(`--params 不是合法 JSON：${originalError.message}`);
  }
  const body = source.slice(1, -1).trim();
  if (!body) return {};
  const parts = [];
  let current = '';
  let quote = '';
  let angle = 0;
  let depth = 0;
  for (const ch of body) {
    if (quote) {
      current += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '<') angle += 1;
    else if (ch === '>') angle = Math.max(0, angle - 1);
    else if (ch === '{' || ch === '[') depth += 1;
    else if (ch === '}' || ch === ']') depth = Math.max(0, depth - 1);
    if (ch === ',' && angle === 0 && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);
  const out = {};
  for (const part of parts) {
    const entry = part.trim();
    if (!entry) continue;
    const colon = entry.indexOf(':');
    const eq = entry.indexOf('=');
    const sep = colon >= 0 && (eq < 0 || colon < eq) ? colon : eq;
    if (sep <= 0) fail(`--params 不是合法 JSON：${originalError.message}`);
    let key = entry.slice(0, sep).trim();
    if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
      key = key.slice(1, -1);
    }
    if (!key) fail(`--params 不是合法 JSON：${originalError.message}`);
    let value = entry.slice(sep + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else if (value === 'null') value = null;
    else if (value === 'true') value = true;
    else if (value === 'false') value = false;
    else if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) value = Number(value);
    out[key] = value;
  }
  return out;
}

function readParamsFlag(raw) {
  if (raw === undefined) return undefined;
  if (raw === true || raw === '') fail('--params 需要一个 JSON 对象，例如 --params \'{"lora_data":"<lora:...:0.8>"}\'');
  const text = String(raw).trim();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    parsed = parseRelaxedParams(text, err);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    fail('--params 需要一个 JSON 对象，例如 {"lora_data":"<lora:...:0.8>"}');
  }
  return parsed;
}

async function needProject() {
  if (flags.project) {
    const project = await getProject(DIR, String(flags.project));
    if (!project) fail(`项目不存在：${flags.project}`);
    return project;
  }
  const projects = await listProjects(DIR);
  if (projects.length === 1) return projects[0];
  if (!projects.length) fail('还没有任何项目，先用 `manga project new --name "名字"` 建一个');
  fail(`有多个项目，请用 --project 指定：${projects.map((p) => p.slug).join(', ')}`);
}

async function needPage(project) {
  const ref = flags.page;
  if (ref === undefined) fail('缺少 --page（页码，从 1 开始）');
  const page = await getPage(DIR, project.slug, ref);
  if (!page) {
    const pages = await listPages(DIR, project.slug);
    fail(`找不到第 ${ref} 页（现有：${pages.map((p) => p.index).join(', ') || '无'}）`);
  }
  return page;
}

/** 把当前页 items 的所有框（按类型上色 + id 标签）画到指定渲染图上，存成独立对照 PNG（不进历史版本） */
async function savePageBoxesPreview(project, page, baseImageFile, outPath) {
  const bytes = await imageBytes(DIR, project.slug, baseImageFile);
  const drawn = drawPageBoxesOverlay({ imageBytes: bytes, pageSize: page.size, items: page.items });
  const target = resolve(outPath || join(DIR, 'previews', `${project.slug}-p${String(page.index).padStart(2, '0')}-boxes.png`));
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, drawn.png);
  return {
    path: target,
    width: drawn.width,
    height: drawn.height,
    count: drawn.count,
    baseImagePath: join(DIR, 'projects', project.slug, 'images', baseImageFile),
  };
}

// ---------------------------------------------------------------- 命令

async function cmdDoctor() {
  const configExists = existsSync(join(CONFIG_DIR, 'config.json'));
  const archiveExists = existsSync(join(DIR, 'projects'));
  const result = {
    ok: true,
    configured: false,
    configDir: CONFIG_DIR,
    archive: DIR,
    archiveExists,
    version: VERSION,
    comfy: { url: '', reachable: false, version: '', checkpoints: 0, loras: 0 },
    workflow: { name: '', ok: false, params: [], error: '' },
    snapref: { name: '', ok: false, params: [], missing: [], node: false, adapters: [], error: '', installUrl: SNAPREF_INSTALL_URL },
    edit: { name: '', ok: false, params: [], missing: [] },
    ckpt: '',
    projects: 0,
    update: null,
    problems: [],
  };

  if (!configExists) {
    result.problems.push('还没有初始化：先运行 `manga init`');
    out(
      result,
      ['未初始化', `配置根：${CONFIG_DIR}`, `存档：${DIR}`, '下一步：manga init --comfy http://127.0.0.1:8188'].join('\n')
    );
    return;
  }

  const config = await readConfig(CONFIG_DIR);
  result.comfy.url = config.comfy.url;
  result.ckpt = (config.params && config.params.ckpt) || '';
  result.workflow.name = config.workflow.name;

  const client = new ComfyClient({ url: config.comfy.url });
  let checkpoints = [];
  let comfyInfo = null;
  try {
    const stats = await client.stats();
    const info = await client.objectInfo();
    comfyInfo = info;
    result.comfy.reachable = true;
    result.comfy.version = stats.system?.comfyui_version || '';
    checkpoints = info.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] || [];
    result.comfy.checkpoints = checkpoints.length;
    result.comfy.loras = info.LoraLoader?.input?.required?.lora_name?.[0]?.length || 0;
  } catch (err) {
    result.comfy.error = err.message;
    result.problems.push(`连不上 ComfyUI：${err.message}`);
  }

  let checked = null;
  try {
    const workflows = await listWorkflows(CONFIG_DIR);
    if (!config.workflow.name) {
      result.problems.push('还没有工作流：把你的「导出 (API)」JSON 发我，改好后用 `manga workflow save` 存进去');
    } else {
      const wf = await readWorkflow(CONFIG_DIR, config.workflow.name).catch((err) => {
        result.problems.push(err.message);
        return null;
      });
      if (wf) {
        checked = checkWorkflow(wf.raw);
        result.workflow = {
          name: wf.name,
          ok: checked.ok,
          params: checked.params.map((p) => p.name),
          error: checked.error || '',
        };
        if (checked.error) result.problems.push(`工作流解析失败：${checked.error}`);
        else if (!checked.ok) result.problems.push(`工作流缺占位符：${checked.missing.map((m) => `{{${m}}}`).join('、')}（manga workflow check）`);
      }
    }
    // 只在工作流真的用到 ckpt 时才要求
    if (checked?.params?.some((p) => p.name === 'ckpt')) {
    if (!result.ckpt) result.problems.push('这个工作流用了 {{ckpt}}，但还没填：manga config set params.ckpt=<文件名>');
      else if (checkpoints.length && !checkpoints.includes(result.ckpt)) result.problems.push(`ckpt「${result.ckpt}」在 ComfyUI 里找不到`);
    }
  } catch (err) {
    result.problems.push(`读取工作流失败：${err.message}`);
  }

  // 修图工作流是可选的：没配就不查；配了但缺文件 / 缺占位符才算问题
  if (config.edit?.name) {
    try {
      const wf = await readWorkflow(CONFIG_DIR, config.edit.name);
      const checkedEdit = checkWorkflow(wf.raw);
      const names = new Set(checkedEdit.params.map((p) => p.name));
      const missing = ['prompt', 'image', 'seed'].filter((key) => !names.has(key));
      result.edit = { name: wf.name, ok: !checkedEdit.error && !missing.length, params: checkedEdit.params.map((p) => p.name), missing };
      if (checkedEdit.error) result.problems.push(`修图工作流解析失败：${checkedEdit.error}`);
      else if (missing.length) {
        result.problems.push(
          `修图工作流缺占位符：${missing.map((m) => `{{${m}}}`).join('、')}（三处：LoadImage 的 image、提示词节点、KSampler 的 seed）`
        );
      }
    } catch (err) {
      result.problems.push(`修图工作流：${err.message}`);
    }
  }

  // 人物参考（SnapRef）工作流：可选，推荐；配了但缺文件 / 缺占位符 / ComfyUI 没节点要报问题
  result.snapref.name = config.snapref?.name || '';
  if (result.comfy.reachable) {
    const node = comfyInfo?.SnapRefMoss;
    result.snapref.node = Boolean(node);
    result.snapref.adapters = node?.input?.required?.adapter?.[0] || [];
  }
  if (config.snapref?.name) {
    try {
      const wf = await readWorkflow(CONFIG_DIR, config.snapref.name);
      const checkedRef = checkWorkflow(wf.raw);
      const names = new Set(checkedRef.params.map((p) => p.name));
      const required = ['prompt', 'width', 'height', 'enable_snapref', 'reference_1'];
      const missing = required.filter((key) => !names.has(key));
      result.snapref = {
        ...result.snapref,
        name: wf.name,
        ok: !checkedRef.error && !missing.length,
        params: checkedRef.params.map((p) => p.name),
        missing,
        error: checkedRef.error || '',
      };
      if (checkedRef.error) result.problems.push(`人物参考工作流解析失败：${checkedRef.error}`);
      else if (missing.length) result.problems.push(`人物参考工作流缺占位符：${missing.map((m) => `{{${m}}}`).join('、')}（manga workflow check --name ${wf.name}）`);
      if (result.comfy.reachable && result.snapref.ok) {
        if (!result.snapref.node) {
          result.problems.push(`SnapRef 工作流已配置，但 ComfyUI 没有 SnapRefMoss 节点（custom_nodes.snapref_moss）；安装说明：${SNAPREF_INSTALL_URL}`);
        } else {
          let adapter = '';
          try {
            const graph = JSON.parse(wf.raw);
            const node = Object.values(graph).find((item) => item?.class_type === 'SnapRefMoss');
            const rawAdapter = String(node?.inputs?.adapter || '').trim();
            const m = rawAdapter.match(/^\{\{\s*[^:}]+:([^}]*)\}\}$/);
            adapter = (m ? m[1] : rawAdapter).trim();
          } catch {
            /* 上面 checkWorkflow 已经处理过 JSON 解析错误 */
          }
          if (adapter && result.snapref.adapters.length && !result.snapref.adapters.includes(adapter)) {
            result.problems.push(`ComfyUI 缺少 SnapRef 适配器「${adapter}」；安装说明：${SNAPREF_INSTALL_URL}`);
          }
        }
      }
    } catch (err) {
      result.snapref.error = err.message;
      result.problems.push(`人物参考工作流：${err.message}（安装说明：${SNAPREF_INSTALL_URL}）`);
    }
  }

  const projects = await listProjects(DIR).catch(() => []);
  result.projects = projects.length;
  if (!archiveExists) result.problems.push(`存档还没建立：${DIR}（运行 manga init 会自动建）`);
  result.configured = result.comfy.reachable && Boolean(result.workflow.name) && result.workflow.ok && result.problems.length === 0;

  // 看一眼有没有新版本：拉远端 package.json 跟本地版本号比。
  // 连不上只是跳过，不算问题、不改退出码；更新本身交给人和 agent（AGENTS.md「8. 更新」）。
  const update = await checkUpdate({
    root: ROOT,
    current: VERSION,
    url: config.update?.url,
    skip: Boolean(flags['no-update']),
    fresh: Boolean(flags.fresh),
    timeoutMs: config.update?.timeoutMs,
  });
  result.update = update;

  out(
    result,
    [
      `配置根：${CONFIG_DIR}`,
      `存档：${DIR}`,
      `ComfyUI：${config.comfy.url} ${result.comfy.reachable ? `✓ ${result.comfy.version}` : '✗ 连不上'}`,
      `工作流：${result.workflow.name || '（未设置）'} ${result.workflow.ok ? `✓ ${result.workflow.params.length} 个参数` : '✗'}`,
      `修图：${config.edit?.name ? `${result.edit.name} ${result.edit.ok ? '✓' : '✗ 缺占位符'}` : '（未配置，网页不显示修图按钮）'}`,
      `人物参考：${config.snapref?.name ? `${result.snapref.name} ${result.snapref.ok ? '✓' : '✗ 缺占位符'}` : `（未配置，可选；推荐安装 SnapRef：${SNAPREF_INSTALL_URL}）`}`,
      `检查点：${result.ckpt || '（不需要）'}`,
      `项目：${projects.length} 个`,
      ...describeUpdate(update, { version: VERSION }),
      result.configured ? '状态：已配置，可以直接开始画' : `状况：${result.problems.length} 个问题`,
      ...result.problems.map((p) => `  - ${p}`),
    ].join('\n')
  );
}

async function cmdInit() {
  await ensureConfig(CONFIG_DIR);
  await ensureArchive(DIR);
  const patch = {};
  if (flags.archive) patch.archive = resolve(String(flags.archive));
  if (flags.comfy) patch.comfy = { url: String(flags.comfy) };
  if (flags.ckpt) patch.defaults = { ckpt: String(flags.ckpt) };
  if (flags.workflow) {
    const saved = await saveWorkflow(CONFIG_DIR, String(flags.workflow), 'default.json');
    patch.workflow = { name: saved.name };
  }
  if (flags.snapref) {
    const saved = await saveWorkflow(CONFIG_DIR, String(flags.snapref), 'snapref.json');
    patch.snapref = { name: saved.name };
  }
  const config = Object.keys(patch).length ? await writeConfig(CONFIG_DIR, patch) : await readConfig(CONFIG_DIR);
  out(
    { ok: true, configDir: CONFIG_DIR, archive: DIR, config },
    [
      `配置：${CONFIG_DIR}`,
      `存档：${DIR}`,
      `ComfyUI：${config.comfy.url}`,
      `工作流：${config.workflow.name}`,
      `人物参考工作流：${config.snapref?.name || '（未配置，可选）'}`,
      config.params && Object.keys(config.params).length ? `工作流参数：${Object.keys(config.params).join(', ')}` : '工作流参数：还没填（manga config set params.名字=值）',
    ].join('\n')
  );
}

async function cmdConfig() {
  const action = positional[1] || 'get';
  if (action === 'get') {
    const config = await readConfig(CONFIG_DIR);
    const key = positional[2];
    if (key) {
      const value = getPath(config, key);
      return out({ ok: true, key, value }, `${key} = ${JSON.stringify(value)}`);
    }
    return out({ ok: true, config }, JSON.stringify(config, null, 2));
  }
  if (action !== 'set') fail('用法：manga config get [键] | manga config set 键=值 [键=值...]');

  let config = await readConfig(CONFIG_DIR);
  const pairs = positional.slice(2);
  if (!pairs.length) fail('至少给一个 键=值');
  for (const pair of pairs) {
    const eq = pair.indexOf('=');
    if (eq < 0) fail(`不是 键=值 形式：${pair}`);
    const key = pair.slice(0, eq);
    const raw = pair.slice(eq + 1);
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      value = raw;
    }
    config = setPath(config, key, value);
  }
  await writeConfig(CONFIG_DIR, config);
  out({ ok: true, config }, `已更新：${pairs.join('，')}`);
}

async function cmdWorkflow() {
  const action = positional[1] || 'list';
  if (action === 'list') {
    const workflows = await listWorkflows(CONFIG_DIR);
    return out(
      { ok: true, workflows },
      table(
        workflows.map((w) => [w.name, w.source, w.ok ? `${w.params.length} 参数` : '解析失败', w.params.map((p) => p.name).join(',')]),
        ['文件', '来源', '状态', '参数']
      )
    );
  }
  if (action === 'path') {
    return out(
      { ok: true, configDir: CONFIG_DIR, workflowsDir: join(CONFIG_DIR, 'workflows'), current: CONFIG.workflow.name, snapref: CONFIG.snapref?.name || '', archive: DIR },
      [
        `配置根：${CONFIG_DIR}`,
        `工作流目录：${join(CONFIG_DIR, 'workflows')}`,
        `当前工作流：${CONFIG.workflow.name}`,
        `人物参考工作流：${CONFIG.snapref?.name || '（未配置，可选）'}`,
        '把改好的工作流 JSON 写到上面目录里的同名文件，或运行 manga workflow save <文件>。',
      ].join('\n')
    );
  }
  if (action === 'save' || action === 'import') {
    const file = positional[2] || flags.file;
    if (!file) fail('用法：manga workflow save <API JSON 文件> [--name default.json] [--as snapref]');
    const name = String(flags.name || (String(flags.as || flags.role) === 'snapref' ? 'snapref.json' : 'default.json'));
    const role = String(flags.as || flags.role || '').toLowerCase();
    const saved = await saveWorkflow(CONFIG_DIR, String(file), name);
    const isSnaprefRole = role === 'snapref' || saved.snapref === true;
    if (!flags['no-activate']) {
      if (isSnaprefRole) await writeConfig(CONFIG_DIR, { snapref: { name: saved.name } });
      else await writeConfig(CONFIG_DIR, { workflow: { name: saved.name } });
    }
    const lines = [
      `已保存 ${saved.name}（${saved.nodeCount} 个节点，${saved.params.length} 个占位符）`,
      `参数：${saved.params.map((p) => `{{${p.name}}}`).join(' ') || '（没有占位符）'}`,
      flags['no-activate']
        ? '没有切换当前工作流（--no-activate）。'
        : isSnaprefRole
          ? '已设为人物参考（SnapRef）工作流；普通页面仍用 workflow.name。'
          : '已设为当前生图工作流。',
      saved.ok
        ? saved.kind === 'edit'
          ? '占位符齐全（{{prompt}} {{image}} {{seed}}）。'
          : isSnaprefRole || saved.snapref
            ? '占位符齐全（prompt / width / height / enable_snapref / reference_1）。'
            : '三项关键占位符齐全（prompt / width / height）。'
        : `缺：${saved.missing.map((m) => `{{${m}}}`).join('、')}`,
    ];
    for (const w of saved.warnings) lines.push(`  提醒：${w}`);
    return out({ ok: saved.ok, workflow: { name: saved.name, kind: role || (saved.snapref ? 'snapref' : saved.kind), params: saved.params, missing: saved.missing, warnings: saved.warnings } }, lines.join('\n'));
  }
  if (action === 'check') {
    const name = String(flags.name || (flags.snapref ? CONFIG.snapref?.name : '') || CONFIG.workflow.name);
    const wf = await readWorkflow(CONFIG_DIR, name);
    const result = checkWorkflow(wf.raw);
    if (!result.error) result.file = wf.file;
    return out(
      { ok: result.ok, ...result, name: wf.name },
      result.error
        ? `解析失败：${result.error}`
        : [
            `${wf.name}：${result.nodeCount} 个节点${result.kind === 'edit' ? '（修图）' : result.snapref ? '（SnapRef 人物参考）' : ''}`,
            `占位符：${result.params.map((p) => `{{${p.name}}}`).join(' ') || '（没有）'}`,
            result.ok ? (result.kind === 'edit' ? '可以修图。' : '可以直接生成。') : `缺：${result.missing.map((m) => `{{${m}}}`).join('、')}`,
            ...result.warnings.map((w) => `  提醒：${w}`),
          ].join('\n')
    );
  }
  if (action === 'show') {
    const name = String(flags.name || (await readConfig(CONFIG_DIR)).workflow.name);
    const wf = await readWorkflow(CONFIG_DIR, name);
    return out({ ok: true, ...wf }, wf.raw);
  }
  fail('用法：manga workflow list | import <文件> | show');
}

async function cmdProject() {
  const action = positional[1] || 'list';
  if (action === 'new') {
    const name = String(flags.name || '').trim();
    if (!name) fail('用法：manga project new --name "项目名" [--size page|page-hd|square|wide] [--canvas 896x1152] [--style mono|color|sketch|real|3d] [--refs]');
    const cfgNow = await readConfig(CONFIG_DIR);
    const style = readStyleFlag(flags.style, cfgNow.defaults.style);
    const canvas = String(flags.canvas || '').match(/^(\d+)x(\d+)$/i);
    const project = await createProject(DIR, {
      name,
      size: String(flags.size || 'page'),
      canvas: canvas ? [Number(canvas[1]), Number(canvas[2])] : cfgNow.defaults.canvas,
      defaults: { style, vertical: cfgNow.defaults.vertical },
      useRefs: Boolean(flags.refs || flags['use-refs']),
    });
    return out(
      { ok: true, project },
      `已创建项目「${project.name}」，slug=${project.slug}${project.useRefs ? '（已开启人物参考）' : ''}`
    );
  }
  if (action === 'list') {
    const projects = await listProjects(DIR);
    const rows = [];
    for (const p of projects) rows.push([p.slug, p.name, p.size, (await listPages(DIR, p.slug)).length]);
    return out({ ok: true, projects }, table(rows, ['slug', '名称', '画布', '页数']));
  }
  if (action === 'show') {
    const project = await needProject();
    const pages = await listPages(DIR, project.slug);
    return out({ ok: true, project, pages }, projectOutline(project, pages));
  }
  if (action === 'set') {
    const project = await needProject();
    const changes = [];
    const rawParams = flags.params !== undefined ? flags.params : projectSetConfigArg;
    if (flags.name !== undefined) {
      if (flags.name === true) fail('--name 需要一个值');
      const nextName = String(flags.name).trim();
      if (!nextName) fail('--name 不能为空');
      if (project.name !== nextName) {
        project.name = nextName;
        changes.push(`名称：${nextName}`);
      }
    }
    if (flags.style !== undefined) {
      const style = readStyleFlag(flags.style, (project.defaults || {}).style || 'mono');
      if ((project.defaults || {}).style !== style) {
        project.defaults = { ...(project.defaults || {}), style };
        changes.push(`默认画风：${style}`);
      }
    }
    if (flags.discarded !== undefined) {
      const raw = String(flags.discarded).trim().toLowerCase();
      const on = ['on', 'true', '1', 'yes'].includes(raw);
      const off = ['off', 'false', '0', 'no'].includes(raw);
      if (!on && !off) fail('--discarded 需要 on|off');
      if (Boolean(project.discarded) !== on) {
        if (on) project.discarded = true;
        else delete project.discarded;
        changes.push(on ? '已标记为废案' : '已取消废案标记');
      }
    }
    if (rawParams !== undefined) {
      const incoming = readParamsFlag(rawParams);
      const next = { ...(project.params || {}) };
      for (const [key, value] of Object.entries(incoming)) {
        const name = String(key).trim();
        if (!name) fail('--params 的键不能为空');
        if (value === null || value === '') {
          if (Object.prototype.hasOwnProperty.call(next, name)) {
            delete next[name];
            changes.push(`工作流参数 ${name}：已清除（跟随全局）`);
          }
        } else {
          if (!Object.prototype.hasOwnProperty.call(next, name) || JSON.stringify(next[name]) !== JSON.stringify(value)) {
            changes.push(`工作流参数 ${name}：已更新`);
          }
          next[name] = value;
        }
      }
      if (Object.keys(next).length) project.params = next;
      else delete project.params;
    }
    if (!changes.length) {
      if (flags.name === undefined && flags.style === undefined && rawParams === undefined && flags.discarded === undefined) {
        fail('用法：manga project set [--project slug] [--name 名字] [--style mono|color|sketch|real|3d] [--discarded on|off] [--params \'{"lora_data":"<lora:...:0.8>"}\']');
      }
      return out({ ok: true, project }, `项目「${project.name}」没有变化`);
    }
    await saveProject(DIR, project);
    return out(
      { ok: true, project },
      `已更新项目「${project.name}」：\n${changes.map((line) => `  ${line}`).join('\n')}`
    );
  }
  if (action === 'refs') {
    const project = await needProject();
    const raw = String(positional[2] || '').trim().toLowerCase();
    const on = ['on', 'true', '1', 'yes'].includes(raw);
    const off = ['off', 'false', '0', 'no'].includes(raw);
    if (!on && !off) fail('用法：manga project refs on|off [--project slug]');
    project.useRefs = on;
    await saveProject(DIR, project);
    return out(
      { ok: true, slug: project.slug, useRefs: project.useRefs },
      `已${on ? '开启' : '关闭'}项目「${project.name}」的人物参考（useRefs=${project.useRefs}）`
    );
  }
  if (action === 'delete') {
    const project = await needProject();
    await removeProject(DIR, project.slug);
    return out({ ok: true }, `已删除项目「${project.name}」`);
  }
  fail('用法：manga project new|set|refs|list|show|delete');
}

async function cmdCharacter() {
  const project = await needProject();
  const action = positional[1] || 'list';
  // 跟 normalizeCharacters 对齐：id 一律小写，页面里的 ref 也永远是小写
  project.characters = normalizeCharacters(project.characters);

  if (action === 'list') {
    const rows = [];
    for (const char of project.characters) {
      rows.push([char.id, char.name, char.note || '', char.look, char.ref?.file ? '有' : '—']);
      for (const variant of variantsOf(char)) {
        rows.push([`  └ ${variant.id}`, variant.name, variant.note || '', variant.look, variant.ref?.file ? '有' : '—']);
      }
    }
    return out(
      { ok: true, characters: project.characters },
      rows.length
        ? table(rows, ['id', '名字', '备注', '外貌（英文）', '参考图'])
        : '这个项目还没有角色，用 `manga character add --id reina --name "CHARACTER ONE - REINA" --look "..."` 加一个',
    );
  }

  const id = cleanCharacterId(flags.id);

  // 参考图：manga character ref generate|set|clear|list --id <角色> [--variant <变种>]
  if (action === 'ref') {
    const sub = positional[2] || 'list';
    if (sub === 'list') {
      const rows = [];
      for (const char of project.characters) {
        if (char.ref) rows.push([char.id, '基础', char.ref.file, char.ref.seed ?? '', char.refPrompt ? '自定义' : '默认']);
        else rows.push([char.id, '基础', '（无）', '', char.refPrompt ? '自定义' : '默认']);
        for (const variant of variantsOf(char)) {
          if (variant.ref) rows.push([`${char.id} / ${variant.id}`, '变种', variant.ref.file, variant.ref.seed ?? '', variant.refPrompt ? '自定义' : '默认']);
          else rows.push([`${char.id} / ${variant.id}`, '变种', '（无）', '', variant.refPrompt ? '自定义' : '默认']);
        }
      }
      return out(
        { ok: true, characters: project.characters },
        rows.length ? table(rows, ['角色', '类型', '文件', 'seed', '提示词']) : '项目里还没有角色。',
      );
    }

    const char = project.characters.find((item) => item.id === id);
    if (!char) fail(`没有这个角色：${id || '（缺 --id）'}，先用 \`manga character list\` 看有哪些`);
    const variantId = cleanCharacterId(flags.variant);
    const variant = variantId ? variantsOf(char).find((item) => item.id === variantId) : null;
    if (variantId && !variant) fail(`「${char.name}」没有这个变种：${variantId}`);

    // 自定义参考图提示词：与 look 分开保存；留空 = 默认四视图模板
    if (sub === 'prompt') {
      const target = variant || char;
      const targetLabel = variant ? `${char.id} / ${variant.id}` : char.id;
      const hasText = flags.text !== undefined;
      const hasFile = flags.file !== undefined;
      const hasClear = Boolean(flags.clear);
      if ([hasText, hasFile, hasClear].filter(Boolean).length > 1) {
        fail('--text、--file、--clear 只能用一个');
      }
      if (hasClear) {
        if (target.refPrompt === undefined) {
          return out({ ok: true, characterId: char.id, variantId: variantId || '', refPrompt: '', promptMode: 'template' }, `${targetLabel} 没有自定义参考图提示词`);
        }
        delete target.refPrompt;
        await saveProject(DIR, project);
        return out(
          { ok: true, characterId: char.id, variantId: variantId || '', refPrompt: '', promptMode: 'template' },
          `已清除 ${targetLabel} 的自定义参考图提示词（恢复默认模板）`,
        );
      }
      let text = '';
      if (hasText) {
        if (flags.text === true) fail('--text 需要一个值');
        text = String(flags.text).trim();
        if (!text) fail('自定义参考图提示词不能为空；恢复默认请用 --clear');
      } else if (hasFile) {
        if (flags.file === true) fail('--file 需要一个路径');
        const file = resolve(String(flags.file));
        text = String(await readFile(file, 'utf8').catch((err) => fail(`读不到提示词文件 ${file}：${err.message}`))).trim();
        if (!text) fail(`提示词文件是空的：${file}`);
      } else {
        const current = String(target.refPrompt || '');
        return out(
          { ok: true, characterId: char.id, variantId: variantId || '', refPrompt: current, promptMode: current ? 'custom' : 'template' },
          current ? `自定义参考图提示词（${targetLabel}）：\n${current}` : `${targetLabel} 使用默认四视图模板（未设置自定义参考图提示词）`,
        );
      }
      target.refPrompt = text;
      await saveProject(DIR, project);
      return out(
        { ok: true, characterId: char.id, variantId: variantId || '', refPrompt: text, promptMode: 'custom' },
        `已设置 ${targetLabel} 的自定义参考图提示词（生成参考图时整段替换默认模板）`,
      );
    }

    if (sub === 'generate') {
      const configNow = await readConfig(CONFIG_DIR);
      const opts = {
        config: configNow,
        seed: flags.seed !== undefined ? flags.seed : undefined,
        dryRun: Boolean(flags['dry-run']),
      };
      const result = await generateReferenceSheet({
        dir: DIR,
        configDir: CONFIG_DIR,
        slug: project.slug,
        project,
        characterId: id,
        variantId,
        opts,
        onProgress: (p) => {
          if (!JSON_MODE && p?.max) process.stderr.write(`\r生成参考图 ${Math.round((p.value / p.max) * 100)}%   `);
        },
      });
      if (!JSON_MODE) process.stderr.write('\r');
      if (result.dryRun) {
        return out(
          { ok: true, ...result },
          [
            `将使用工作流 ${result.workflow}，seed=${result.seed}${result.derived ? '（参考基础图生成变种）' : ''}${result.promptMode === 'custom' ? '，自定义提示词' : ''}`,
            result.prompt,
          ].join('\n')
        );
      }
      const target = variant ? `${char.name}（${variant.name}）` : char.name;
      const lines = [
        `已生成参考图：${target}`,
        `图片：${result.image}`,
        `seed：${result.seed}，工作流：${result.workflow}${result.derived ? '（参考基础图）' : ''}${result.promptMode === 'custom' ? '，自定义提示词' : ''}`,
      ];
      return out({ ok: true, ...result }, lines.join('\n'));
    }

    if (sub === 'set') {
      const file = flags.file ? resolve(String(flags.file)) : '';
      if (!file) fail('用法：manga character ref set --id <角色> --file <图片> [--variant <变种>]');
      const buffer = await readFile(file).catch((err) => fail(`读不到图片 ${file}：${err.message}`));
      const ext = (file.split('.').pop() || 'png').toLowerCase();
      const result = await attachReferenceUpload({
        dir: DIR,
        slug: project.slug,
        project,
        characterId: id,
        variantId,
        buffer,
        ext: ['png', 'jpg', 'jpeg', 'webp'].includes(ext) ? ext : 'png',
        note: flags.note ? String(flags.note) : '',
      });
      return out({ ok: true, ...result }, `已设置参考图：${result.image}`);
    }

    if (sub === 'clear') {
      const result = await clearReference({ dir: DIR, project, characterId: id, variantId });
      return out({ ok: true, ...result }, `已清除${variant ? `变种 ${variant.id} ` : '角色 '}${char.id} 的参考图`);
    }

    fail('用法：manga character ref generate|set|clear|prompt|list --id <角色> [--variant <变种>]');
  }

  // 变种：manga character variant set|remove|list --id <角色> --variant <变种>
  if (action === 'variant') {
    const sub = positional[2] || 'list';
    const char = project.characters.find((item) => item.id === id);
    if (!char) fail(`没有这个角色：${id || '（缺 --id）'}，先用 \`manga character list\` 看有哪些`);
    const variantId = cleanCharacterId(flags.variant);

    if (sub === 'list') {
      const rows = variantsOf(char).map((variant) => [variant.id, variant.name, variant.note || '', variant.look]);
      return out(
        { ok: true, variants: variantsOf(char) },
        rows.length
          ? table(rows, ['变种 id', '名字（进提示词）', '备注', '差分外貌（英文）'])
          : `「${char.name}」还没有变种，用 \`manga character variant set --id ${id} --variant 15_nude --look "..."\` 加一个`,
      );
    }
    if (!variantId) fail('需要 --variant（ASCII，例如 15_nude）');

    if (sub === 'set') {
      const look = String(flags.look || '').trim();
      if (!look) fail('需要 --look：这个变种的差分外貌（英文），会拼在基础外貌后面');
      const previous = variantsOf(char).find((variant) => variant.id === variantId) || null;
      // 没给 --name / --note 就沿用这个变种原来的，别因为改个外貌把名字和备注打没
      const name = String(flags.name || previous?.name || variantId).trim();
      const note = String(flags.note !== undefined ? flags.note : previous?.note || '').trim();
      const entry = { id: variantId, name, look, ...(note ? { note } : {}), ...(previous?.ref ? { ref: previous.ref } : {}) };
      // 更新已有变种时原位替换以保持默认顺序（第一个变种为默认），只有新建才追加到末尾
      const list = previous
        ? variantsOf(char).map((variant) => (variant.id === variantId ? entry : variant))
        : [...variantsOf(char), entry];
      char.variants = normalizeVariants(list);
      await saveProject(DIR, project);
      return out(
        { ok: true, character: char.id, variant: { id: variantId, name, look, ...(note ? { note } : {}), ...(previous?.ref ? { ref: previous.ref } : {}) } },
        `已${previous ? '更新' : '添加'}变种 ${name}（${char.id} / ${variantId}）`,
      );
    }

    if (sub === 'remove') {
      const beforeCharacters = normalizeCharacters(project.characters);
      const before = variantsOf(char).length;
      char.variants = variantsOf(char).filter((variant) => variant.id !== variantId);
      if (variantsOf(char).length === before) fail(`「${char.name}」没有这个变种：${variantId}`);
      if (!char.variants.length) delete char.variants;
      const afterCharacters = normalizeCharacters(project.characters);
      project.characters = afterCharacters;
      await saveProject(DIR, project);
      const cascaded = await cascadeCharacterChanges(DIR, project.slug, beforeCharacters, afterCharacters);
      const pruned = await pruneUnusedAssets(DIR, project.slug);
      return out(
        { ok: true, cascaded, pruned },
        `已删除变种 ${variantId}（${char.id}）${cascaded.pages ? `，同步清理了 ${cascaded.pages} 页里的引用` : ''}`
      );
    }

    fail('用法：manga character variant list|set|remove --id <角色> [--variant <变种> --name "NUDE 15" --look "…"]');
  }

  if (action === 'add' || action === 'set') {
    if (!id) fail('需要 --id，只允许 ASCII（例如 reina）');
    const existing = project.characters.find((char) => char.id === id);
    // 只想改外貌时别把名字打回 id：没给 --name 就沿用原来的
    const name = String(flags.name || existing?.name || id).trim();
    const look = String(flags.look || '').trim();
    const note = String(flags.note || '').trim();
    if (!look) fail('需要 --look：英文基础外貌（永久特征：年龄、发型、五官、肤色、体型；服装与裸体写进变种），不要写汉字名');

    if (existing) {
      existing.name = name;
      existing.look = look;
      // 同理：没传 --note 就别动备注，传了空串才清掉
      if (flags.note !== undefined) {
        if (note) existing.note = note;
        else delete existing.note;
      }
    } else {
      project.characters.push({ id, name, look, ...(note ? { note } : {}) });
    }
    await saveProject(DIR, project);
    // 名字里的编号是 summary 自动解析角色表的依据，写错不拦，只提醒
    const named = /^CHARACTER\s+\w+\s*-\s*\S+/i.test(name)
      ? ''
      : `\n提示：名字建议写成「CHARACTER ONE - ${name}」，summary 会自动带上这个编号`;
    const savedChar = project.characters.find((char) => char.id === id);
    return out(
      { ok: true, character: savedChar },
      `已${existing ? '更新' : '添加'}角色 ${name}（${id}）${named}`,
    );
  }

  if (action === 'remove') {
    const beforeCharacters = normalizeCharacters(project.characters);
    const afterCharacters = beforeCharacters.filter((char) => char.id !== id);
    if (afterCharacters.length === beforeCharacters.length) fail(`没有这个角色：${id}`);
    project.characters = afterCharacters;
    await saveProject(DIR, project);
    const cascaded = await cascadeCharacterChanges(DIR, project.slug, beforeCharacters, afterCharacters);
    const pruned = await pruneUnusedAssets(DIR, project.slug);
    return out(
      { ok: true, cascaded, pruned },
      `已删除角色 ${id}${cascaded.pages ? `，同步清理了 ${cascaded.pages} 页里的引用` : ''}`
    );
  }

  fail('用法：manga character list|add|set|remove|variant [--id ID --name 名字 --look "英文外貌"] [--variant 变种]');
}

async function cmdPage() {
  const action = positional[1] || 'list';
  const project = await needProject();

  if (action === 'new') {
    const created = await createPage(DIR, project.slug, {
      title: String(flags.title || ''),
      items: flags.blank ? [] : undefined,
    });
    return out({ ok: true, page: created.page }, `已新建第 ${created.page.index} 页（${created.page.id}），${created.page.items.length} 项`);
  }

  if (action === 'list') {
    const pages = await listPages(DIR, project.slug);
    return out(
      { ok: true, pages },
      table(
        pages.map((p) => [p.index, p.id, p.title || '—', p.items]),
        ['页', 'id', '标题', '项']
      )
    );
  }

  if (action === 'show') {
    const page = await needPage(project);
    if (JSON_MODE) return out({ ok: true, page }, '');
    const asJson = flags.summary === false || flags.summary === 'false';
    return out({ ok: true, page }, asJson ? JSON.stringify(page, null, 2) : pageOutline(page));
  }

  if (action === 'set') {
    const page = await needPage(project);
    let patch = null;
    if (flags.file) patch = JSON.parse(await readFile(resolve(String(flags.file)), 'utf8'));
    else if (flags.patch) patch = JSON.parse(String(flags.patch));
    if (!patch) fail('需要 --file <patch.json> 或 --patch \'{"title":"..."}\'');

    const next = applyPatch(page, patch, { replace: Boolean(flags.replace) });
    const ops = diffPage(page, next);
    const refused = checkScope(await readConfig(CONFIG_DIR), ops);
    if (refused.length) {
      fail(`这些改动超出了允许范围（${refused.join('、')}）：${ops.map(describeOp).join('；')}`, 'scope');
    }
    const saved = await savePage(DIR, project.slug, next, { actor: 'cli' });
    return out(
      { ok: true, page: saved.page, ops: saved.ops },
      saved.ops.length ? `已保存第 ${page.index} 页\n${saved.ops.map((o) => `  ${describeOp(o)}`).join('\n')}` : '没有变化'
    );
  }


  if (action === 'cast') {
    const page = await needPage(project);
    const sub = positional[2] || 'list';
    const cast = castOfPage(page);
    if (sub === 'list') {
      const rows = cast.map((entry) => [
        entry.ref,
        entry.variant || '—',
        entry.weight !== undefined ? String(entry.weight) : '默认',
      ]);
      return out(
        { ok: true, cast, page: page.id },
        rows.length ? table(rows, ['角色', '变种', '权重']) : `第 ${page.index} 页还没有配置本页角色`
      );
    }
    const chars = Array.isArray(project.characters) ? project.characters : [];
    const ref = cleanCharacterId(flags.ref);
    if (!ref) fail('需要 --ref（项目角色表里的 id），先用 `manga character list` 看有哪些');
    const owner = chars.find((char) => char.id === ref);
    if (!owner) fail(`项目里没有这个角色：${ref}（现有：${chars.map((c) => c.id).join(', ') || '无'}）`);
    if (sub === 'add') {
      const variants = variantsOf(owner);
      const wanted = cleanCharacterId(flags.variant);
      if (wanted && !variants.some((variant) => variant.id === wanted)) {
        fail(`「${owner.name}」没有这个变种：${wanted}（现有：${variants.map((v) => v.id).join(', ') || '无'}）`);
      }
      const variant = wanted || (variants[0]?.id || '');
      const entry = variant ? { ref, variant } : { ref };
      if (flags.weight !== undefined) {
        if (flags.weight === true || flags.weight === '') fail('--weight 需要一个 0–2 的数字');
        const weight = normalizeCastWeight(flags.weight);
        if (weight === undefined) fail(`--weight 不是合法数字：${flags.weight}`);
        entry.weight = weight;
      }
      const duplicate = cast.some((e) => e.ref === ref && (e.variant || '') === variant);
      if (duplicate) {
        return out(
          { ok: true, cast, page: page.id, unchanged: true },
          `「${ref}」${variant ? `（${variant}）` : ''}已在第 ${page.index} 页的本页角色中（同角色可再加其他 --variant）`
        );
      }
      const nextCast = normalizeCast([...cast, entry]);
      const saved = await savePage(DIR, project.slug, { ...page, cast: nextCast }, { actor: 'cli' });
      return out(
        { ok: true, cast: saved.page.cast, page: saved.page },
        `已把「${ref}」${variant ? `（${variant}）` : ''}加入第 ${page.index} 页的本页角色`
      );
    }
    const hasVariantFlag = flags.variant !== undefined;
    const wantedVariant = cleanCharacterId(flags.variant);
    const variantLabel = (v) => (v ? `（${v}）` : '');
    if (sub === 'weight') {
      const matches = cast
        .map((entry, i) => ({ entry, i }))
        .filter(({ entry }) => entry.ref === ref && (!hasVariantFlag || (entry.variant || '') === wantedVariant));
      if (!hasVariantFlag && cast.filter((entry) => entry.ref === ref).length > 1) {
        const list = cast.filter((entry) => entry.ref === ref).map((entry) => entry.variant || '基础').join(', ');
        fail(`「${ref}」在第 ${page.index} 页有多个变种条目（${list}），请用 --variant 指定要改哪一个（基础角色写 --variant ""）`);
      }
      const index = matches[0]?.i ?? -1;
      if (index < 0) fail(`第 ${page.index} 页的本页角色里没有「${ref}」${hasVariantFlag ? variantLabel(wantedVariant) || '（基础）' : ''}`);
      const clearing = flags.default === true || flags.reset === true;
      if (!clearing && (flags.weight === undefined || flags.weight === true || flags.weight === '')) {
        fail('需要 --weight <0-2>，或用 --default 恢复默认权重');
      }
      const weight = clearing ? undefined : normalizeCastWeight(flags.weight);
      if (!clearing && weight === undefined) fail(`--weight 不是合法数字：${flags.weight}`);
      const nextCast = cast.map((entry, i) => {
        if (i !== index) return entry;
        if (weight === undefined) {
          const { weight: _drop, ...rest } = entry;
          return rest;
        }
        return { ...entry, weight };
      });
      const saved = await savePage(DIR, project.slug, { ...page, cast: nextCast }, { actor: 'cli' });
      const label = `${ref}${hasVariantFlag ? variantLabel(wantedVariant) || '（基础）' : ''}`;
      return out(
        { ok: true, cast: saved.page.cast, page: saved.page },
        weight === undefined
          ? `已恢复「${label}」在第 ${page.index} 页的默认权重`
          : `已把「${label}」在第 ${page.index} 页的权重设为 ${weight}`
      );
    }
    if (sub === 'remove') {
      const nextCast = cast.filter(
        (entry) => entry.ref !== ref || (hasVariantFlag && (entry.variant || '') !== wantedVariant)
      );
      if (nextCast.length === cast.length) {
        fail(`第 ${page.index} 页的本页角色里没有「${ref}」${hasVariantFlag ? variantLabel(wantedVariant) || '（基础）' : ''}`);
      }
      const saved = await savePage(DIR, project.slug, { ...page, cast: nextCast }, { actor: 'cli' });
      const label = `${ref}${hasVariantFlag ? variantLabel(wantedVariant) || '（基础）' : ''}`;
      return out(
        { ok: true, cast: saved.page.cast, page: saved.page },
        `已从第 ${page.index} 页的本页角色移除「${label}」`
      );
    }
    fail('用法：manga page cast list|add|remove|weight --page N [--ref ID] [--variant V] [--weight W]');
  }

  if (action === 'add-character') {
    const page = await needPage(project);
    const ref = String(flags.ref || '').trim().toLowerCase();
    if (!ref) fail('需要 --ref（项目角色表里的 id），先用 `manga character list` 看有哪些');
    const chars = Array.isArray(project.characters) ? project.characters : [];
    const owner = chars.find((char) => char.id === ref);
    if (!owner) {
      fail(`项目里没有这个角色：${ref}（现有：${chars.map((c) => c.id).join(', ') || '无'}）`);
    }

    // 变种：给了就校验，没给就取第一个（顺序即默认值）
    const wanted = String(flags.variant || '').trim().toLowerCase();
    const variants = variantsOf(owner);
    const fallback = wanted ? '' : variants[0]?.id || '';
    if (wanted && !variants.some((variant) => variant.id === wanted)) {
      fail(`「${owner.name}」没有这个变种：${wanted}（现有：${variants.map((v) => v.id).join(', ') || '无'}）`);
    }
    const variant = wanted || fallback;

    let bbox = null;
    const raw = String(flags.bbox || '').trim();
    if (raw) {
      const nums = raw.split(/[,\s]+/).filter(Boolean).map(Number);
      if (nums.length !== 4 || nums.some((n) => !Number.isFinite(n))) fail('--bbox 要四个数：x1,y1,x2,y2');
      bbox = nums;
    }

    const existing = page.items.filter((it) => it.type === 'character').length;
    const item = createItem('character', {
      ref,
      variant,
      bbox:
        bbox ||
        [40 + (existing % 4) * 36, 900 + (existing % 3) * 28, 300 + (existing % 4) * 36, 1240 + (existing % 3) * 28],
      ...(flags.desc ? { desc: String(flags.desc) } : {}),
    });

    const next = { ...page, items: [...page.items, item] };
    const saved = await savePage(DIR, project.slug, next, { actor: 'cli' });
    const hint = flags.desc
      ? ''
      : '\n还没有 desc：这一格不会出图，补上「CHARACTER ONE - 名字, inside PANEL ONE only, 姿势」才会进提示词';
    const picked = variant && !wanted ? `，默认用了第一个变种 ${variant}` : '';
    return out(
      { ok: true, item, page: saved.page },
      `已把「${ref}」加到第 ${page.index} 页（${item.id}）${picked}，拖到想要的位置即可${hint}`,
    );
  }

  if (action === 'boxes') {
    const page = await needPage(project);
    const store = await getVersions(DIR, project.slug);
    const base = sourceVersion(store, page.id);
    if (!base) return fail('这一页还没有生成图片：先 render 出图，再用 page boxes 生成框位对照图', 'page');
    try {
      const saved = await savePageBoxesPreview(project, page, base.file, flags.out ? String(flags.out) : '');
      return out(
        {
          ok: true,
          boxPreview: saved.path,
          base: base.id,
          image: saved.baseImagePath,
          width: saved.width,
          height: saved.height,
          count: saved.count,
        },
        [
          `第 ${page.index} 页框位对照图已生成（基于 ${base.id}，${saved.width}×${saved.height}，共 ${saved.count} 个框）`,
          `对照图：${saved.path}（用 Read 打开这张图，对比提示词框与实际画面位置）`,
          `干净原图：${saved.baseImagePath}`,
          '颜色规则：蓝=分格 panel，红=人物 character，绿=气泡 bubble，黄=其他框；标签是 item id（对应 page show 第一列）',
        ].join('\n')
      );
    } catch (err) {
      return fail(err.message, 'page');
    }
  }

  if (action === 'scale') {
    const page = await needPage(project);
    const factor = Number(flags.factor);
    if (!Number.isFinite(factor) || factor < 0.5 || factor > 4) fail('需要 --factor <0.5-4 的出图分辨率倍率>（默认 1）');
    const next = { ...page };
    if (factor === 1) delete next.renderScale;
    else next.renderScale = factor;
    const saved = await savePage(DIR, project.slug, next);
    return out(
      { ok: true, renderScale: factor },
      `第 ${page.index} 页出图分辨率倍率已设为 ${factor}×（版面画布 ${page.size.join('×')} 不变，出图尺寸会按比例放大/缩小），render 生效`
    );
  }

  if (action === 'delete') {
    const page = await needPage(project);
    const result = await removePage(DIR, project.slug, page.id);
    const note = result.pages.length
      ? `，剩余 ${result.pages.length} 页已重排页码`
      : '，项目里已经没有页面了';
    return out(
      { ok: true, ...result },
      `已删除第 ${page.index} 页（${result.removedVersions} 个历史版本一起删除${note}）`
    );
  }

  fail('用法：manga page new|list|show|set|cast|add-character|delete');
}

async function cmdVersion() {
  const project = await needProject();
  const action = positional[1] || 'list';
  const store = await getVersions(DIR, project.slug);

  if (action === 'list') {
    let items = store.items;
    let page = null;
    if (flags.page !== undefined) {
      page = await needPage(project);
      items = items.filter((version) => version.page === page.id);
    }
    const rows = items.map((version) => [
      version.id,
      version.page,
      version.kind || 'render',
      version.hasLayout ? '可应用' : '无版面快照',
      currentOf(store, version.page) === version.id ? '当前' : '',
    ]);
    const head = page ? `第 ${page.index} 页` : '项目';
    return out(
      { ok: true, versions: items, currentByPage: store.currentByPage },
      rows.length
        ? `${head}的版本：\n${table(rows, ['id', '页面', '类型', '版面', '采用'])}`
        : `${head}还没有历史版本`
    );
  }

  if (action !== 'apply' && action !== 'delete') {
    fail('用法：manga version list [--page N] | manga version apply --id vNNN [--page N] | manga version delete --id vNNN [--page N]');
  }
  const id = String(flags.id || '').trim();
  if (!id) fail('需要 --id（版本号，例如 v001；用 `manga version list` 查看）');
  const picked = store.items.find((version) => version.id === id);
  if (!picked) fail(`版本不存在：${id}`);
  let page = null;
  if (flags.page !== undefined) page = await needPage(project);
  else page = await getPage(DIR, project.slug, picked.page);
  if (!page) fail(`版本 ${id} 所属页面已不存在：${picked.page}`);
  if (picked.page !== page.id) fail(`版本 ${id} 不属于第 ${page.index} 页`);

  if (action === 'apply') {
    const result = await applyVersion(DIR, project.slug, page.id, id);
    return out(
      { ok: true, page: result.page, current: id },
      `已把 ${id} 的版面应用到第 ${page.index} 页（只恢复 items），并采用这一版图片`
    );
  }
  const result = await removeVersion(DIR, project.slug, page.id, id);
  const current = currentOf(result.store, page.id);
  return out(
    { ok: true, removed: result.removed.id, current, pruned: result.pruned },
    `已删除第 ${page.index} 页的版本 ${id}${current ? `，当前采用 ${current}` : '，这一页没有图了'}`
  );
}

/**
 * 应用补丁：数组默认按 id 合并（只改你写的那几条），--replace 才是整体替换。
 * 删除用 patch.removePanels / patch.removeBubbles 显式列出 id。
 */
function applyPatch(page, patch, { replace = false } = {}) {
  const next = { ...page };
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'items' || key === 'removeItems') continue;
    if (key === 'id') continue;
    next[key] = value;
  }

  const mergeItems = (existing, incoming, factory) => {
    if (replace) return incoming.map((item) => (item.id ? item : factory(item)));
    const out = existing.map((item) => ({ ...item }));
    for (const item of incoming || []) {
      if (item?.id) {
        const index = out.findIndex((x) => x.id === item.id);
        if (index >= 0) out[index] = { ...out[index], ...item, id: item.id };
        else out.push(factory(item));
      } else {
        out.push(factory(item));
      }
    }
    return out;
  };

  let items = mergeItems(page.items, patch.items, (item) => createItem(item.type || 'panel', item));
  if (Array.isArray(patch.removeItems)) items = items.filter((it) => !patch.removeItems.includes(it.id));

  return { ...next, items, id: page.id };
}

function checkScope(config, ops) {
  const editable = config.editable || {};
  const refused = new Set();
  for (const op of ops) {
    if (op.op === 'page' && op.field === 'style' && editable.style === false) refused.add('画风');
    if (op.target === 'panel' && editable.layout === false) refused.add('版面');
    if (op.target === 'bubble') {
      if (op.op === 'bbox' && editable.layout === false) refused.add('版面');
      if (op.op === 'text' && editable.text === false) refused.add('台词');
      if (op.op === 'field' && op.field === 'type' && editable.bubbleType === false) refused.add('气泡类型');
      if (op.op === 'add' && editable.text === false) refused.add('台词');
    }
  }
  return [...refused];
}

async function cmdCompile() {
  const project = await needProject();
  const page = await needPage(project);
  const compiled = compilePage(page, project);
  const warnings = compiled.warnings;
  if (JSON_MODE) return out({ ok: true, doc: compiled.doc, warnings, stats: compiled.stats }, '');
  return out(
    { ok: true, warnings, stats: compiled.stats },
    `第 ${page.index} 页编译结果（${compiled.stats.items} 项，summary ${compiled.stats.chars} 字符，${compiled.stats.bytes} 字节）\n${warningsText(warnings)}`
  );
}

async function cmdRender() {
  const project = await needProject();
  const page = await needPage(project);
  const config = await readConfig(CONFIG_DIR);

  if (flags['dry-run']) {
    const prepared = await prepareRender({ dir: DIR, configDir: CONFIG_DIR, project, page, config, opts: flags });
    if (!prepared.ok) return fail(prepared.error, 'render');
    const refs = prepared.snapref?.enabled
      ? `\n人物参考：${prepared.snapref.refs.map((r) => `${r.charId}${r.variant ? `/${r.variant}` : ''} → ${r.file}`).join('，')}`
      : '';
    // --json 默认只给轻量摘要；整张工作流 graph 与填参仅在显式加 --full 时返回，避免撑爆上下文
    const payload = flags.full
      ? { ok: true, dryRun: true, workflow: prepared.workflow, values: prepared.values, snapref: prepared.snapref, warnings: prepared.warnings, graph: prepared.graph }
      : { ok: true, dryRun: true, workflow: prepared.workflow, seed: prepared.values.seed, snapref: prepared.snapref, warnings: prepared.warnings };
    return out(
      payload,
      `会使用工作流 ${prepared.workflow}，seed=${prepared.values.seed}${refs}\n${warningsText(prepared.warnings)}`
    );
  }

  const started = Date.now();
  // 预览服务器开着的话，播报一声：网页那边立刻能看到「生成中…」，而不是等出图落地
  const reporter = await createReporter({ dir: DIR });
  await reporter.start({ project: project.slug, page: page.id, index: page.index, title: page.title || '', kind: 'render' });
  try {
    const result = await renderPage({
      dir: DIR,
      configDir: CONFIG_DIR,
      slug: project.slug,
      project,
      page,
      config,
      opts: flags,
      onProgress: (p) => {
        if (!JSON_MODE && p?.max) process.stderr.write(`\r生成中 ${Math.round((p.value / p.max) * 100)}%   `);
        reporter.tick(p?.max ? Math.round((p.value / p.max) * 100) : undefined);
      },
    });
    if (!JSON_MODE) process.stderr.write('\r');
    await reporter.done({
      versionId: result.version?.id,
      image: result.image,
      ...(Number.isFinite(result.seed) ? { seed: result.seed } : {}),
    });
    let boxPreviewPath = '';
    let boxPreviewNote = '';
    if (flags['box-preview']) {
      try {
        const preview = await savePageBoxesPreview(project, page, result.file, '');
        boxPreviewPath = preview.path;
        boxPreviewNote = `框位对照图：${preview.path}（用 Read 打开，对比提示词框与实际画面位置）`;
      } catch (err) {
        boxPreviewNote = `⚠ 图片已生成并保存，但框位对照图生成失败：${err.message}`;
      }
    }
    const human = [
      `第 ${page.index} 页已生成（${Date.now() - started}ms）`,
      `图片：${result.image}`,
      `seed：${result.seed}`,
      ...(result.snapref?.enabled
        ? [`人物参考：${result.snapref.refs.map((r) => `${r.charId}${r.variant ? `/${r.variant}` : ''}`).join('，')}`]
        : []),
      ...(boxPreviewNote ? [boxPreviewNote] : []),
      warningsText(result.warnings),
    ].join('\n');
    out({ ok: true, ...result, ...(boxPreviewPath ? { boxPreview: boxPreviewPath } : {}) }, human);
  } catch (err) {
    await reporter.fail(err);
    return fail(err.message, 'render');
  }
}

async function cmdEdit() {
  const project = await needProject();
  const page = await needPage(project);
  const config = await readConfig(CONFIG_DIR);

  const opts = { ...flags };
  if (flags.overlay || flags.marks) {
    return fail('CLI 修图不再支持 --overlay / --marks 参数，请改用 --box <id>[:颜色] 或 --rect x1,y1,x2,y2[:颜色]', 'edit');
  }

  const markLines = [];
  const markWarnings = [];
  if (flags.box !== undefined || flags.rect !== undefined) {
    const resolved = resolveBoxMarks({ page, boxArgs: flags.box, rectArgs: flags.rect });
    if (!resolved.ok) return fail(resolved.error, 'edit');
    if (!String(flags.prompt || '').trim()) {
      return fail('画框修图需要写 --prompt，例如 --prompt "把红色方框里的气泡删掉"', 'edit');
    }
    const store = await getVersions(DIR, project.slug);
    const base = sourceVersion(store, page.id);
    if (!base) return fail('这一页还没有生成图：先 render 或网页生成一版图片再画框修图', 'edit');
    try {
      const baseBytes = await imageBytes(DIR, project.slug, base.file);
      opts.overlay = drawEditBoxesOverlay({ imageBytes: baseBytes, pageSize: page.size, marks: resolved.marks }).png;
    } catch (err) {
      return fail(err.message, 'edit');
    }
    opts.overlayExt = 'png';
    opts.marks = resolved.marks;
    for (const mark of resolved.marks) {
      const origin = mark.refId ? 'item ' + mark.refId : '自定义框 ' + mark.id;
      markLines.push('  ' + origin + '：' + mark.hex + '（提示词写「' + mark.promptColor + '色方框」）bbox=[' + mark.bbox.join(',') + ']');
    }
    markWarnings.push(...resolved.warnings);
  }

  if (flags['dry-run']) {
    const prepared = await prepareEdit({ dir: DIR, configDir: CONFIG_DIR, project, page, config, opts });
    if (!prepared.ok) return fail(prepared.error, 'edit');
    const graph = fillEdit(prepared, '<上传后的参考图>');
    return out(
      { ok: true, dryRun: true, workflow: prepared.workflow, base: prepared.base.id, prompt: prepared.prompt, marks: prepared.marks, values: prepared.values, graph },
      [
        `会基于 ${prepared.base.id} 修图，工作流 ${prepared.workflow}`,
        `提示词：${prepared.prompt}`,
        ...(markLines.length ? ['画框清单（提示词用颜色指代即可）：', ...markLines] : []),
        ...markWarnings.map((w) => `提醒：${w}`),
      ].join('\n')
    );
  }

  const started = Date.now();
  // 修图同样播报：网页浮窗里能看到「修图中…」，完成后结果直接落进列表
  const reporter = await createReporter({ dir: DIR });
  await reporter.start({
    project: project.slug,
    page: page.id,
    index: page.index,
    title: page.title || '',
    kind: 'edit',
    prompt: String(flags.prompt || '').slice(0, 200),
  });
  try {
    const result = await editPage({
      dir: DIR,
      configDir: CONFIG_DIR,
      slug: project.slug,
      project,
      page,
      config,
      opts,
      onProgress: (p) => {
        if (!JSON_MODE && p?.max) process.stderr.write(`\r修图中 ${Math.round((p.value / p.max) * 100)}%   `);
        reporter.tick(p?.max ? Math.round((p.value / p.max) * 100) : undefined);
      },
    });
    if (!JSON_MODE) process.stderr.write('\r');
    await reporter.done({ versionId: result.version?.id, image: result.image });
    const human = [
      `第 ${page.index} 页已修好（${Date.now() - started}ms，基于 ${result.base}）`,
      `图片：${result.image}`,
      `版本：${result.version.id}`,
      `提示词：${result.prompt}`,
      ...(markLines.length ? ['画框清单（提示词用颜色指代即可）：', ...markLines] : []),
      ...markWarnings.map((w) => `提醒：${w}`),
    ].join('\n');
    out({ ok: true, ...result }, human);
  } catch (err) {
    await reporter.fail(err);
    return fail(err.message, err.code || 'edit');
  }
}

/** 局域网 IPv4 访问地址列表（--host 0.0.0.0 / --lan 时展示给用户） */
async function lanUrlsFor(port) {
  const { networkInterfaces } = await import('node:os');
  const urls = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    if (/vEthernet|Hyper-V|VMware|VirtualBox|Loopback|Docker|Tailscale|WSL/i.test(name)) continue;
    for (const item of list || []) {
      if (item.family === 'IPv4' && !item.internal) urls.push(`http://${item.address}:${port}`);
    }
  }
  return urls;
}

async function cmdServe() {
  const port = Number(flags.port || 5123);
  // --lan 等价于 --host 0.0.0.0；不传则交给环境变量 HOST 或 config.json 的 server.host
  const host = flags.lan ? '0.0.0.0' : typeof flags.host === 'string' ? flags.host : '';
  const pidFile = join(DIR, 'server.pid');
  if (existsSync(pidFile)) {
    const pid = Number((await readFile(pidFile, 'utf8')).trim());
    try {
      process.kill(pid, 0);
      const extra = host ? '\n服务已在运行，如需更换监听地址请先执行 `node manga.mjs stop` 再重新 serve。' : '';
      return out({ ok: true, running: true, url: `http://127.0.0.1:${port}` }, `预览服务已经在跑：http://127.0.0.1:${port}${extra}`);
    } catch {
      await rm(pidFile, { force: true });
    }
  }

  const child = spawn(process.execPath, [SERVER], {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, MOSS_ARCHIVE: DIR, PORT: String(port), ...(host ? { HOST: host } : {}) },
  });
  child.unref();
  await writeFile(pidFile, String(child.pid), 'utf8');

  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 40; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) break;
    } catch {
      /* 还没起来 */
    }
  }
  if (flags.open) openBrowser(url);
  let lanText = '';
  try {
    const info = JSON.parse(await readFile(join(DIR, 'server.json'), 'utf8'));
    if (info?.host === '0.0.0.0' || info?.host === '::') {
      const urls = await lanUrlsFor(port);
      lanText = urls.map((u) => `\n局域网访问：${u}`).join('');
    }
  } catch {
    /* server.json 读不到就只给本机地址 */
  }
  out({ ok: true, running: true, url, pid: child.pid }, `预览已启动：${url}${lanText}\n改完页面保存后刷新即可；关闭用 manga stop`);
}

async function cmdStop() {
  // 按端口找进程：不依赖 pid 文件，start.bat / serve / node server.mjs 都能关
  const port = Number(flags.port || 5123);
  const pids = await pidsOnPort(port);
  if (!pids.length) {
    await rm(join(DIR, 'server.pid'), { force: true });
    return out({ ok: true, running: false }, '预览服务没有在跑');
  }
  for (const pid of pids) {
    try {
      process.kill(pid);
    } catch {
      /* 已经没了 */
    }
  }
  await rm(join(DIR, 'server.pid'), { force: true });
  out({ ok: true, running: false, port }, `预览服务已关闭（端口 ${port}）`);
}

/** 查某个端口上的监听进程（Windows / *nix） */
async function pidsOnPort(port) {
  try {
    if (process.platform === 'win32') {
      const { execSync } = await import('node:child_process');
      const text = execSync(`netstat -ano | findstr :${port}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      // TIME_WAIT 行的 PID 是 0；process.kill(0) 會殺死 CLI 自己的 process group，
      // 必须滤掉 0 与自身 PID，否则 stop 时好时坏（netstat 行序不定）。
      return [...new Set(text.split('\n').map((l) => l.trim().split(/\s+/).pop()).filter((v) => /^\d+$/.test(v)))]
        .map(Number)
        .filter((p) => p > 0 && p !== process.pid);
    }
    const { execSync } = await import('node:child_process');
    const text = execSync(`lsof -ti :${port}`, { encoding: 'utf8' });
    return text.split('\n').map((v) => Number(v.trim())).filter(Boolean);
  } catch {
    return [];
  }
}

async function cmdOpen() {
  const port = Number(flags.port || 5123);
  const url = `http://127.0.0.1:${port}`;
  openBrowser(url);
  out({ ok: true, url }, url);
}

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
  } catch {
    /* 打不开就算了，URL 已经打印 */
  }
}

function cmdHelp() {
  process.stdout.write(`moss-manga CLI v${VERSION}

  配置
    manga doctor                          检查配置、ComfyUI、工作流、有没有新版本
                                          （--fresh 强制重查，--no-update 不联网）
    manga init [--comfy URL] [--ckpt NAME] [--workflow FILE] [--snapref FILE] [--archive DIR]
    manga config get [键] | config set 键=值 ...
    manga workflow path                   打印工作流该放哪（配置根）
    manga workflow save <文件> [--name default.json] [--as snapref] [--no-activate]
    manga workflow check [--name default.json | --snapref]
    manga workflow list | show

  项目与页面
    manga project new --name "名字" [--size page] [--canvas 896x1152] [--style color] [--refs]
    manga project set [--project slug] [--name 名字] [--style color] [--discarded on|off] [--params '{"lora_data":"<lora:...:0.8>"}']  改项目设置 / 废案标记 / 工作流参数（--params 别名 --config，值写 null 清除）
    manga project refs on|off                    开启 / 关闭项目的人物参考（SnapRef）
    manga project list | show | delete
    manga character list                         项目角色表（外貌只写一次）
    manga character add --id shion --name "CHARACTER ONE - SHION" --look "18, long straight black hair, ..."
    manga character set --id shion --look "..."  改某个角色
    manga character remove --id shion
    manga character variant set --id shion --variant 15_nude --name "NUDE 15" --look "15 years old, completely naked"
    manga character variant remove --id shion --variant 15_nude
    manga character ref generate --id shion [--variant 15_nude] [--dry-run]
    manga character ref prompt --id shion [--variant 15_nude] (--text "..." | --file prompt.txt | --clear)
    manga character ref set --id shion [--variant 15_nude] --file ref.png
    manga character ref clear --id shion [--variant 15_nude]
    manga character ref list
    manga page new [--title 标题] [--blank]     默认给一个整页框，排版自己定
    manga page list
    manga page show --page N [--summary]
    manga page set  --page N --file patch.json   items 按 id 合并
    manga page scale --page N --factor 2         设当前页出图分辨率倍率（0.5–4，版面画布与框不变）
    manga page boxes --page N [--out 路径.png]    生成「当前页图 + 所有 item 框和 id 标签」对照图（用 Read 看）
    manga page cast list|add|remove|weight --page N [--ref ID] [--variant V] [--weight W]   本页角色（同角色可加多个不同变种；remove 带 --variant 只删该变种）
    manga page delete --page N                    删除页面、版本与不再被引用的图片，重排其余页码
   manga version list [--page N] | manga version apply --id vNNN | manga version delete --id vNNN

  出图
    manga compile --page N                       开发调试：打印编译统计与校验（--json 返回 doc，不含重复字符串）
    manga render  --page N [--seed S] [--steps N] [--dry-run [--full]] [--no-ref] [--box-preview]
    manga edit    --page N --prompt "把左上角气泡的尾巴删掉" [--seed S] [--dry-run]
    manga edit    --page N [--box id:颜色]... [--rect x1,y1,x2,y2:颜色]... --prompt "把红色方框里的气泡删掉"

  预览
    manga serve [--port 5123] [--host 0.0.0.0 | --lan] [--open] | manga stop | manga open

 全局：--dir <存档目录>  --project <slug>  --json
`);
}

// ---------------------------------------------------------------- 分发

const COMMANDS = {
  doctor: cmdDoctor,
  init: cmdInit,
  config: cmdConfig,
  workflow: cmdWorkflow,
  project: cmdProject,
  character: cmdCharacter,
  page: cmdPage,
  version: cmdVersion,
  compile: cmdCompile,
  render: cmdRender,
  edit: cmdEdit,
  serve: cmdServe,
  stop: cmdStop,
  open: cmdOpen,
  help: async () => cmdHelp(),
};

const handler = COMMANDS[command];
if (!handler) {
  cmdHelp();
  process.exitCode = 2;
} else {
  try {
    await handler();
  } catch (err) {
    fail(err.message, err.code || 'error');
  }
}

