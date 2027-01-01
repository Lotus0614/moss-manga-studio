// 渲染一页：编译 → 选工作流（普通 / SnapRef）→ 填工作流 → 上传参考图 → 提交 ComfyUI → 取图 → 存版本。

import { compilePage } from '../../core/compile.mjs';
import { blocking } from '../../core/validate.mjs';
import { scalePageGeometry } from '../../core/manga-doc.mjs';
import { planPageReferences, SNAPREF_INSTALL_URL } from '../../core/references.mjs';
import { collectDefaults } from '../../core/placeholders.mjs';
import { comfyFromSettings } from './comfy.mjs';
import { readWorkflow, buildValues, fillWorkflow, checkWorkflow } from './workflow.mjs';
import { saveImage, addVersion, imageBytes, getPage, pruneUnusedAssets } from './archive.mjs';

export async function prepareRender({ dir, configDir = dir, project, page, config, opts = {} }) {
  // 出图分辨率倍率：不改页面画布与版面坐标，只生成一份等比放大后的临时编译输入喂给模型与工作流
  const renderScale = Number(page.renderScale);
  const renderDoc = Number.isFinite(renderScale) && renderScale !== 1 ? scalePageGeometry(page, renderScale) : page;
  const compiled = compilePage(renderDoc, project);
  const errors = blocking(compiled.warnings);
  if (errors.length) {
    const message =
      errors.length === 1
        ? `这一页还有错误：${errors[0].message}`
        : `这一页还有 ${errors.length} 个错误：\n${errors.map((err) => `- ${err.message}`).join('\n')}`;
    return { ok: false, error: message, errors, warnings: compiled.warnings };
  }

  const refPlan = planPageReferences({ page: renderDoc, project, opts });
  const warnings = [...compiled.warnings, ...refPlan.warnings];

  if (!config.workflow?.name) {
    return {
      ok: false,
      error: '还没有工作流：把你的 ComfyUI「导出 (API)」JSON 发我，改好占位符后用 `manga workflow save` 存进去',
      warnings,
    };
  }

  let workflowName = config.workflow.name;
  const configuredSnapref = String(config.snapref?.name || '').trim();
  if (refPlan.enabled && configuredSnapref) workflowName = configuredSnapref;

  let workflow;
  try {
    workflow = await readWorkflow(configDir, workflowName);
  } catch (err) {
    if (refPlan.enabled && configuredSnapref && workflowName === configuredSnapref) {
      return {
        ok: false,
        error: `本页有角色参考图，但 SnapRef 工作流 ${configuredSnapref} 读取失败：${err.message}（安装说明：${SNAPREF_INSTALL_URL}）`,
        warnings,
      };
    }
    return { ok: false, error: err.message, warnings };
  }

  // 修图工作流（带 {{image}}）喂不进生图：它没有 {{width}}/{{height}}，误配了要说清楚
  const meta = checkWorkflow(workflow.raw);
  if (meta.kind === 'edit') {
    return {
      ok: false,
      error: `工作流 ${workflow.name} 是修图工作流（含 {{image}}），不能拿来生图；修图用 \`manga edit\``,
      warnings,
    };
  }

  // 有参考图时必须走 SnapRef 工作流：
  //   1) 配了 config.snapref.name → 用这份单独的工作流
  //   2) 没配但普通工作流本身带 SnapRef 占位符 → 也允许
  //   3) 都没有 → 提示安装（--no-ref 可以临时关参考图回退普通工作流）
  let snaprefMode = false;
  if (refPlan.enabled) {
    if (!meta.snapref) {
      if (configuredSnapref && workflow.name === configuredSnapref) {
        return {
          ok: false,
          error: `SnapRef 工作流 ${workflow.name} 没有 SnapRef 占位符（{{enable_snapref}} / {{reference_1}}）；用 \`manga workflow check --name ${workflow.name}\` 检查`,
          warnings,
        };
      }
      return {
        ok: false,
        error:
          `本页有角色参考图，但还没有配置 SnapRef 工作流。请导入 SnapRef 工作流并运行 ` +
          '`manga workflow save <snapref.json> --name snapref.json --as snapref`；' +
          `安装说明：${SNAPREF_INSTALL_URL}（也可以 \`manga render --no-ref\` 临时关闭参考图）`,
        warnings,
      };
    }
    if (!meta.ok) {
      return {
        ok: false,
        error: `SnapRef 工作流 ${workflow.name} 缺占位符：${meta.missing.map((m) => `{{${m}}}`).join('、')}；用 \`manga workflow check --name ${workflow.name}\` 检查`,
        warnings,
      };
    }
    snaprefMode = true;
  }

  // 取值：自动项覆盖一切；用户参数 项目 > 全局
  const auto = buildValues({ page: renderDoc, opts });
  auto.prompt = compiled.json;
  if (snaprefMode) Object.assign(auto, refPlan.values);
  const values = { ...(config.params || {}), ...(project?.params || {}), ...auto };

  let graph;
  try {
    graph = fillWorkflow(workflow.raw, values);
  } catch (err) {
    return { ok: false, error: err.message, warnings };
  }

  const defaults = collectDefaults(workflow.raw);
  const effective = { ...defaults, ...(config.params || {}), ...(project?.params || {}), ...auto };
  const snapref = snaprefMode
    ? {
        enabled: true,
        workflow: workflow.name,
        mode: String(effective.mode || 'Character'),
        multiCharacter: refPlan.multiCharacter,
        fidelity: effective.fidelity ?? null,
        strength: effective.strength ?? null,
        characterStrength: effective.character_strength ?? null,
        styleStrength: effective.style_strength ?? null,
        refs: refPlan.snapshot.refs,
      }
    : { enabled: false, refs: [] };

  const uploads = snaprefMode
    ? refPlan.refs.map((ref) => ({ file: ref.file, remote: ref.remote, name: ref.remote.split('/').pop() }))
    : [];

  return {
    ok: true,
    graph,
    values,
    workflow: workflow.name,
    compiled,
    warnings,
    snapref,
    uploads,
  };
}

export async function renderPage({ dir, configDir, slug, project, page, config, opts = {}, onProgress }) {
  const prepared = await prepareRender({ dir, configDir, project, page, config, opts });
  if (!prepared.ok) throw Object.assign(new Error(prepared.error), { warnings: prepared.warnings });

  // 排队 / 出图期间页面可能被删掉：别给已删页面保存图片或写版本
  const ensurePage = async () => {
    const current = await getPage(dir, slug, page.id).catch(() => null);
    if (!current) throw new Error(`第 ${page.index} 页已被删除，本次出图没有保存`);
  };
  await ensurePage();

  const client = comfyFromSettings(config);
  // 角色参考图：传到 ComfyUI input/moss_ref/，路径和工作流里填的 reference_N 一致
  for (const upload of prepared.uploads || []) {
    const buffer = await imageBytes(dir, slug, upload.file);
    await client.uploadImage(buffer, upload.name, { subfolder: 'moss_ref' });
  }

  const result = await client.run(prepared.graph, {
    timeoutMs: Number(opts.timeoutMs) || config.comfy?.timeoutMs || 180000,
    onProgress: (p) => onProgress?.(p),
  });

  const image = result.images[0];
  if (!image) throw new Error('ComfyUI 没有返回任何图片（工作流里需要一个 SaveImage 之类节点）');

  const buffer = await client.view({ filename: image.filename, subfolder: image.subfolder, type: image.type });
  await ensurePage();
  const ext = (image.filename.split('.').pop() || 'png').toLowerCase();
  const stored = await saveImage(dir, slug, buffer, ext);
  try {
    await ensurePage();
  } catch (err) {
    await pruneUnusedAssets(dir, slug).catch(() => {});
    throw err;
  }

  const version = await addVersion(dir, slug, {
    page: page.id,
    pageIndex: page.index,
    image: stored.url,
    file: stored.file,
    hash: stored.hash,
    kind: 'render',
    items: JSON.parse(JSON.stringify(page.items || [])),
    promptJson: prepared.compiled.json,
    seed: prepared.values.seed,
    width: prepared.values.width,
    height: prepared.values.height,
    params: Object.fromEntries(
      Object.entries(prepared.values).filter(([k]) => !['prompt', 'width', 'height'].includes(k))
    ),
    ...(prepared.snapref?.enabled ? { snapref: prepared.snapref } : {}),
    workflow: prepared.workflow,
    comfyPromptId: result.promptId,
    ms: result.ms,
  });

  return {
    version,
    image: stored.url,
    file: stored.file,
    seed: prepared.values.seed,
    ms: result.ms,
    warnings: prepared.warnings,
    snapref: prepared.snapref,
  };
}
