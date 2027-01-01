// 生成 / 上传角色参考人设图（半身 + 三视图）。
//
// 基础图（默认裸体）：普通文生图工作流 + Layout JSON，风格跟随项目默认画风。
// 变种图：
//   角色已有基础图 → SnapRef 工作流，带基础图当参考
//   没有基础图      → 普通文生图重新画
// 结果存进项目 images/，元数据挂在 character.ref / variant.ref。

import { normalizeCharacters, normalizeRef } from '../../core/characters.mjs';
import { buildReferenceSheet } from '../../core/refsheet.mjs';
import { remoteRefPath, SNAPREF_INSTALL_URL } from '../../core/references.mjs';
import { comfyFromSettings } from './comfy.mjs';
import { readWorkflow, fillWorkflow, pickSeed, checkWorkflow } from './workflow.mjs';
import { saveImage, imageBytes, saveProject, pruneUnusedAssets } from './archive.mjs';

const httpError = (message, status = 400) => Object.assign(new Error(message), { status });

function disabledSnaprefValues() {
  const values = { enable_snapref: false, multi_character: false };
  for (let i = 1; i <= 8; i += 1) {
    values[`reference_${i}`] = 'none';
    values[`weight_${i}`] = 1;
  }
  values.mix_roles = 'char,style,style,style,style,style,style,style';
  return values;
}

function findTarget(project, characterId, variantId) {
  const chars = normalizeCharacters(project.characters);
  project.characters = chars;
  const char = chars.find((item) => item.id === String(characterId || '').trim().toLowerCase());
  if (!char) throw httpError(`项目里没有角色「${characterId || ''}」`);
  let variant = null;
  if (variantId) {
    variant = (char.variants || []).find((item) => item.id === String(variantId || '').trim().toLowerCase());
    if (!variant) throw httpError(`角色「${char.id}」没有变种「${variantId}」`);
  }
  return { char, variant };
}

/** 预检 + 拼图，不碰 ComfyUI；--dry-run 和实际生成共用 */
export async function prepareReferenceSheet({
  configDir,
  config,
  project,
  character,
  variant = null,
  seed: seedInput,
}) {
  const style = project?.defaults?.style || 'mono';
  const customPrompt = String((variant ? variant.refPrompt : character.refPrompt) || '').trim();
  const sheet = buildReferenceSheet({ character, variant, style, customPrompt });
  const promptMode = sheet.custom ? 'custom' : 'template';
  const derived = Boolean(variant && character.ref?.file);

  const configuredSnapref = String(config?.snapref?.name || '').trim();
  let workflowName = '';
  if (derived) {
    workflowName = configuredSnapref || String(config?.workflow?.name || '');
    if (!workflowName) {
      throw httpError(
        `还没有可用的 SnapRef 工作流：请先导入 SnapRef 工作流并运行 \`manga workflow save <snapref.json> --name snapref.json --as snapref\`。安装说明：${SNAPREF_INSTALL_URL}`
      );
    }
  } else {
    workflowName = String(config?.workflow?.name || '');
    if (!workflowName) throw httpError('还没有生图工作流：先用 `manga workflow save` 导入普通文生图工作流');
  }

  let workflow;
  try {
    workflow = await readWorkflow(configDir, workflowName);
  } catch (err) {
    throw httpError(
      derived && configuredSnapref
        ? `SnapRef 工作流 ${configuredSnapref} 读取失败：${err.message}（安装说明：${SNAPREF_INSTALL_URL}）`
        : err.message
    );
  }
  const meta = checkWorkflow(workflow.raw);
  if (meta.kind === 'edit') throw httpError(`工作流 ${workflow.name} 是修图工作流，不能拿来生成参考图`);
  if (!meta.ok) {
    throw httpError(
      `工作流 ${workflow.name} 缺占位符：${meta.missing.map((m) => `{{${m}}}`).join('、')}；用 \`manga workflow check --name ${workflow.name}\` 检查`
    );
  }
  if (derived && !meta.snapref) {
    throw httpError(
      configuredSnapref && workflow.name === configuredSnapref
        ? `SnapRef 工作流 ${workflow.name} 没有 SnapRef 占位符（{{enable_snapref}} / {{reference_1}}）`
        : `要参考基础人物图生成变种图，需要先接入 SnapRef 工作流；安装说明：${SNAPREF_INSTALL_URL}`
    );
  }

  const seed = pickSeed(seedInput);
  const auto = {
    prompt: sheet.json,
    width: sheet.size[0],
    height: sheet.size[1],
    seed,
  };
  if (derived) {
    Object.assign(auto, disabledSnaprefValues(), {
      enable_snapref: true,
      reference_1: remoteRefPath(character.ref.file),
      multi_character: false,
    });
  } else if (meta.snapref) {
    Object.assign(auto, disabledSnaprefValues());
  }
  const values = { ...(config?.params || {}), ...(project?.params || {}), ...auto };
  const graph = fillWorkflow(workflow.raw, values);

  return {
    ok: true,
    graph,
    values,
    workflow: workflow.name,
    sheet,
    promptMode,
    derived,
    seed,
    upload: derived
      ? { file: character.ref.file, remote: auto.reference_1, name: auto.reference_1.split('/').pop() }
      : null,
  };
}

export async function generateReferenceSheet({
  dir,
  configDir,
  slug,
  project,
  characterId,
  variantId = '',
  opts = {},
  onProgress,
}) {
  const { char, variant } = findTarget(project, characterId, variantId);
  const prepared = await prepareReferenceSheet({
    configDir,
    config: opts.config,
    project,
    character: char,
    variant,
    seed: opts.seed,
  });
  if (opts.dryRun) {
    return {
      ok: true,
      dryRun: true,
      workflow: prepared.workflow,
      seed: prepared.seed,
      derived: prepared.derived,
      promptMode: prepared.promptMode,
      prompt: prepared.sheet.json,
      doc: prepared.sheet.doc,
      values: prepared.values,
      graph: prepared.graph,
    };
  }

  const config = opts.config;
  const client = comfyFromSettings(config);
  if (prepared.upload) {
    const buffer = await imageBytes(dir, slug, prepared.upload.file);
    await client.uploadImage(buffer, prepared.upload.name, { subfolder: 'moss_ref' });
  }

  const result = await client.run(prepared.graph, {
    timeoutMs: Number(opts.timeoutMs) || config?.comfy?.timeoutMs || 180000,
    onProgress: (p) => onProgress?.(p),
  });
  const output = result.images[0];
  if (!output) throw httpError('ComfyUI 没有返回任何图片（工作流里需要一个保存图片的节点）', 500);
  const bytes = await client.view({ filename: output.filename, subfolder: output.subfolder, type: output.type });
  const ext = (output.filename.split('.').pop() || 'png').toLowerCase();
  const stored = await saveImage(dir, slug, bytes, ext);

  const createdAt = new Date().toISOString();
  const ref = normalizeRef(
    variant
      ? {
          file: stored.file,
          source: 'generated',
          seed: prepared.seed,
          workflow: prepared.workflow,
          createdAt,
        }
      : {
          file: stored.file,
          source: 'generated',
          seed: prepared.seed,
          workflow: prepared.workflow,
          createdAt,
        }
  );
  if (variant) variant.ref = ref;
  else char.ref = ref;
  await saveProject(dir, project);
  await pruneUnusedAssets(dir, slug);

  return {
    ok: true,
    characterId: char.id,
    variantId: variant?.id || '',
    character: char,
    variant,
    ref,
    image: stored.url,
    file: stored.file,
    url: stored.url,
    seed: prepared.seed,
    workflow: prepared.workflow,
    promptMode: prepared.promptMode,
    derived: prepared.derived,
    ms: result.ms,
    project,
  };
}

/** 上传现成图片当参考图（原图或自绘人设图） */
export async function attachReferenceUpload({
  dir,
  slug,
  project,
  characterId,
  variantId = '',
  buffer,
  ext = 'png',
  note,
}) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw httpError('没有收到图片数据');
  const { char, variant } = findTarget(project, characterId, variantId);
  const stored = await saveImage(dir, slug, buffer, ext);
  const ref = normalizeRef({ file: stored.file, source: 'uploaded', ...(note ? { note } : {}) });
  if (variant) variant.ref = ref;
  else char.ref = ref;
  await saveProject(dir, project);
  await pruneUnusedAssets(dir, slug);
  return { ok: true, characterId: char.id, variantId: variant?.id || '', character: char, variant, ref, image: stored.url, file: stored.file, project };
}

/** 清掉参考图；旧图片没有其它引用时一并清理 */
export async function clearReference({ dir, project, characterId, variantId = '' }) {
  const { char, variant } = findTarget(project, characterId, variantId);
  if (variant) delete variant.ref;
  else delete char.ref;
  await saveProject(dir, project);
  const pruned = await pruneUnusedAssets(dir, project.slug);
  return { ok: true, characterId: char.id, variantId: variant?.id || '', pruned };
}

export default { prepareReferenceSheet, generateReferenceSheet, attachReferenceUpload, clearReference };
