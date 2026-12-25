# 内置工作流安装（Agent 指南）

用户在第 5 步选了**内置工作流**时读这份。只处理用户选中的工作流，没选的不安装、不校验。

下面的代码片段都是模板：先看环境，再按实际情况改写路径、文件名后运行。**不要写一个全自动大脚本把全部步骤包死**；按步骤检查、报告、执行，出问题停在哪一步就清楚。

## 工作流对应

| 工作流 | 内置模板 | 导入为 | 启用 |
| --- | --- | --- | --- |
| MOSS Image 生图 | `examples/workflows/MOSS_IMAGE_API.json` | `default.json` | `workflow.name = default.json` |
| MOSS Image SnapRef | `examples/workflows/MOSS_IMAGE_SNAPREF_API.json` | `snapref.json` | `snapref.name = snapref.json` |
| Qwen Image 2.1 修图 | `examples/workflows/QEWN_MANGA_API.json` | `edit.json` | `edit.name = edit.json` |

三份模板里的占位符已经写好，**不需要再问参数、也不需要手改 JSON**；只有模型文件名和用户 ComfyUI 里已有的不一致时才改文件名。

## 第 1 步：确认 ComfyUI 位置和版本

问用户 ComfyUI 根目录在哪（目录里应有 `main.py`、`models/`、`custom_nodes/`），不要扫全盘乱猜。

检查 ComfyUI 是否可连、版本号：

```bash
node manga.mjs doctor --json
```

也可以直接看接口：

```js
const base = 'http://127.0.0.1:8188';
const stats = await (await fetch(`${base}/system_stats`)).json();
const info = await (await fetch(`${base}/object_info`)).json();
console.log(stats.system.comfyui_version); // system.comfyui_version
```

- 要求 **ComfyUI ≥ v0.42.0**
- 版本不够：先停在这里，告诉用户当前版本和升级建议；不要继续装模型
- 连不上：先让用户启动 ComfyUI

## 第 2 步：检查缺失项

按用户选择的范围检查；模型路径写的是相对 ComfyUI 根目录的位置。

### MOSS Image

| 放到 ComfyUI 下 | 来源（ModelScope） | 大小 | 说明 |
| --- | --- | --- | --- |
| `models/diffusion_models/MOSS/moss_image_sft_int8_convrot.safetensors` | `Comfy-Org/MOSS-Image` → `diffusion_models/moss_image_sft_int8_convrot.safetensors` | 5.41 GB | 要 **SFT int8**；备选 `moss_image_sft_bf16.safetensors` |
| `models/text_encoders/qwen3.5_9b_int8_convrot.safetensors` | `Comfy-Org/MOSS-Image` → `text_encoders/qwen3.5_9b_int8_convrot.safetensors` | 9.75 GB | 优先 int8；备选 bf16 |
| `models/vae/flux2-vae.safetensors` | `Comfy-Org/MOSS-Image` → `vae/flux2-vae.safetensors` | 0.34 GB | 内置模板用这个名字 |
| `models/loras/moss/lora_latest.safetensors` | `lodestones/MOSS-Image-SFT-8-steps-dmd` → `lora_latest.safetensors` | 1.19 GB | 加速 LoRA，用 `lora_latest` |

### Qwen Image 2.1（修图）

| 放到 ComfyUI 下 | 来源（ModelScope） | 大小 | 说明 |
| --- | --- | --- | --- |
| `models/diffusion_models/ali/qwen_image_2.1_turbo_int8_convrot.safetensors` | `Comfy-Org/Qwen-Image-2.1` → `diffusion_models/qwen_image_2.1_turbo_int8_convrot.safetensors` | 7.26 GB | 要 **Turbo int8** |
| `models/text_encoders/qwen3vl_8b_int8_convrot.safetensors` | `Comfy-Org/Qwen-Image-2.1` → `text_encoders/qwen3vl_8b_int8_convrot.safetensors` | 9.35 GB | 优先 int8 |
| `models/vae/qwen_image_2.1_vae_bf16.safetensors` | `Comfy-Org/Qwen-Image-2.1` → `vae/qwen_image_2.1_vae_bf16.safetensors` | 0.68 GB | 官方只提供 bf16 |

### SnapRef（仅选了才检查）

沿用现有安装说明：https://hf-mirror.com/0ppxnhximxr/SnapRef-Moss-v4

需要：

- 节点：`SnapRefMoss`（`custom_nodes/snapref_moss`）
- 适配器：`models/snapref_moss/snapref_moss_v4.safetensors`

### 插件 / 节点

- `LoRA Text Loader (LoraManager)`：MOSS 和 SnapRef 模板都要用到
  - 插件：https://github.com/willmiao/ComfyUI-Lora-Manager
  - 装到 `custom_nodes/ComfyUI-Lora-Manager`
- `SnapRefMoss`：只在选了 SnapRef 时需要
- `QwenImage21Cache`、`TextEncodeQwenImage21`、`ComfySwitchNode`、`SkipLayerGuidanceDiTSimple` 是 ComfyUI 核心节点；缺失通常说明版本太低

### 怎么判断缺什么

- 文件：直接查 ComfyUI 根目录下是否存在对应文件
- 已有模型复用：如果同角色已有可用文件（例如 bf16，或放在别的子目录），**复用已有的**，导入前把模板里对应文件名改成它，不要重复下载
- 缺失时优先选 int8；VAE 等没有 int8 的用官方文件名
- 节点：看 `/object_info` 里有没有对应 `class_type`；刚装完的插件 / 模型可能要重启 ComfyUI 后才会出现在这里
- 可以先写个临时检查脚本，输出「缺失的模型 + 体积 + 缺失的节点」，例如：

```js
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const root = 'C:/path/to/ComfyUI';
const base = 'http://127.0.0.1:8188';
const info = await (await fetch(`${base}/object_info`)).json();

const missing = [];
for (const p of [
  'models/diffusion_models/MOSS/moss_image_sft_int8_convrot.safetensors',
  'models/text_encoders/qwen3.5_9b_int8_convrot.safetensors',
  'models/vae/flux2-vae.safetensors',
  'models/loras/moss/lora_latest.safetensors',
]) {
  if (!existsSync(join(root, p))) missing.push(p);
}
console.log({ missing, loraManager: !!info['LoRA Text Loader (LoraManager)'], snapref: !!info.SnapRefMoss });
```

把结果整理给用户看：缺哪些、总共要下多少 GB、还剩多少磁盘。全部模型约 34 GB 起（MOSS + Qwen，未算 SnapRef）。

## 第 3 步：安装插件 / 节点

按缺失项安装：

```bash
git -C "<ComfyUI>/custom_nodes" clone https://github.com/willmiao/ComfyUI-Lora-Manager
```

- 目标目录已存在就先检查，不要覆盖用户改过的插件
- SnapRef 按上面的安装说明装节点和适配器
- 装完自定义节点需要重启 ComfyUI；可以等模型下完一起重启，但重启前别反复检查节点是否出现

## 第 4 步：下载缺失模型

下载地址格式：

```text
https://www.modelscope.cn/models/<仓库>/resolve/master/<仓库内路径>
```

例如：

```text
https://www.modelscope.cn/models/Comfy-Org/MOSS-Image/resolve/master/vae/flux2-vae.safetensors
```

每次只处理缺失文件；先建目标目录，下载到 `.part`，完成后再重命名为目标文件名并核对大小。可以用 curl、Node 或 ModelScope 下载工具，按自己的环境写小脚本即可。Windows 下例如：

```powershell
curl.exe -L --fail --retry 3 -C - -o "<目标>.part" "https://www.modelscope.cn/models/Comfy-Org/MOSS-Image/resolve/master/diffusion_models/moss_image_sft_int8_convrot.safetensors"
Rename-Item "<目标>.part" "<目标>"
```

下完一个文件就确认大小和上表一致；失败就保留 `.part` 或删掉重下，不要把半成品当正式文件。目录要自己建好：

- `models/diffusion_models/MOSS/`
- `models/diffusion_models/ali/`
- `models/text_encoders/`
- `models/vae/`
- `models/loras/moss/`
- `models/snapref_moss/`（SnapRef）

## 第 5 步：导入内置工作流

只导入用户选中的那几份：

```bash
node manga.mjs workflow save examples/workflows/MOSS_IMAGE_API.json --name default.json
node manga.mjs workflow save examples/workflows/MOSS_IMAGE_SNAPREF_API.json --name snapref.json --as snapref
node manga.mjs workflow save examples/workflows/QEWN_MANGA_API.json --name edit.json --no-activate
node manga.mjs config set edit.name=edit.json
```

- 如果第 2 步复用了不同文件名的已有模型，先把模板里对应 `unet_name` / `clip_name` / `vae_name` / `lora_name` 改成实际文件名再保存
- 不要改占位符
- 导入后逐个检查：

```bash
node manga.mjs workflow check --json
node manga.mjs workflow check --snapref --json
node manga.mjs workflow check --name edit.json --json
```

## 第 6 步：重启并验收

模型和插件都要等 ComfyUI 重启后才生效。重启后重新检查：

```bash
node manga.mjs doctor --json
```

确认：

- ComfyUI 可连且版本 ≥ 0.42.0
- 已选工作流都是 `ok: true`，没有缺失占位符
- 选了 SnapRef：`snapref.node` 为 true，适配器在列表里
- 选了 Qwen：`edit.ok` 为 true
- `problems` 为空

如果模型明明放了却仍提示缺：检查文件名 / 目录大小写、ComfyUI 是否重启、是否用了自定义模型路径。内置模板本身有问题就向用户报告，不要私自改仓库模板。
