// 角色参考人设图（半身 + 三视图）的 Layout JSON 生成器。
// 纯函数：只拼 prompt，不连 ComfyUI。文案模板与坐标在 config/manga.mjs 的 REFERENCE_SHEET。

import { STYLES, REFERENCE_SHEET } from '../config/manga.mjs';
import { toMoss } from './manga-doc.mjs';

const fill = (template, vars = {}) =>
  String(template || '').replace(/\{(\w+)\}/g, (match, key) =>
    vars[key] !== undefined ? String(vars[key]) : match,
  );

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 黑白 / 线稿：把颜色词换成明度词，避免 reference sheet 出彩色 */
export function sanitizeColorWords(text, map = REFERENCE_SHEET.monoColorWords) {
  const source = String(text || '');
  const keys = Object.keys(map || {}).sort((a, b) => b.length - a.length);
  if (!keys.length || !source) return source;
  const re = new RegExp(`\\b(${keys.map(escapeRe).join('|')})\\b`, 'gi');
  return source.replace(re, (matched) => map[matched.toLowerCase()] || matched);
}

export function styleOfReferenceSheet(style = 'mono') {
  return STYLES.find((item) => item.value === style) || STYLES[0];
}

/**
 * @param {{character:object, variant?:object|null, style?:string, customPrompt?:string}} input
 */
export function buildReferenceSheet({ character, variant = null, style = 'mono', customPrompt = '' } = {}) {
  const styleInfo = styleOfReferenceSheet(style);
  const styleValue = styleInfo.value;
  const mono = styleValue === 'mono' || styleValue === 'sketch';
  const clean = (text) => (mono ? sanitizeColorWords(text) : String(text || ''));

  const baseLook = String(character?.look || '').trim();
  const variantLook = variant ? String(variant.look || '').trim() : '';

  const identity = clean([baseLook, variantLook].filter(Boolean).join(', '));
  const bodyPhrase = variant ? '' : 'completely nude';
  const subject = [identity, bodyPhrase].filter(Boolean).join(', ');

  const width = REFERENCE_SHEET.size[0];
  const height = REFERENCE_SHEET.size[1];
  const size = { width, height };

  // 自定义参考图提示词：整段覆盖，不拼 look / 不自动追加 completely nude / 不做颜色词替换
  const custom = String(customPrompt || '').trim();
  if (custom) {
    return {
      json: custom,
      doc: null,
      size: [width, height],
      style: styleValue,
      identity,
      subject,
      custom: true,
    };
  }

  const styleCaption =
    REFERENCE_SHEET.styleCaptions[styleValue] || REFERENCE_SHEET.styleCaptions.mono;
  const summaryCaption = [
    styleCaption,
    REFERENCE_SHEET.intro,
    identity ? fill(REFERENCE_SHEET.identityLead, { identity }) : '',
    bodyPhrase ? `${bodyPhrase}.` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const items = REFERENCE_SHEET.views.map((view) => ({
    label: 'object',
    caption: fill(view.caption, { subject }),
    bbox: toMoss(view.bbox, size),
  }));

  const doc = {
    summary: {
      meta: [
        'character reference sheet',
        'character turnaround',
        REFERENCE_SHEET.styleMeta[styleValue] || 'character reference',
      ].slice(0, 4),
      canvas: 'single',
      caption: summaryCaption,
    },
    items,
    bbox_coord_space: 'abs_centralized',
    bbox_format: 'yxyx',
  };

  return {
    json: JSON.stringify(doc),
    doc,
    size: [width, height],
    style: styleValue,
    identity,
    subject,
    custom: false,
  };
}

export default { buildReferenceSheet, sanitizeColorWords };
