// 漫画方言：这个项目对「漫画」这件事的全部约定。
//
// 页面字段、item 类型、枚举词表、句子模板、summary 写法，全在这一个文件里。
// 内核与网页直接 import 这个文件，用下面导出的数据和查询函数。

const pick = (list, value) =>
    list.find((option) => option.value === value) || null;

// ---------------------------------------------------------------- 词表
// 每项都是 { value, label, phrase?, ... }：value 存进 JSON，label 是界面上显示的字，
// phrase 是拼进提示词的那句英文。多出来的键由这一项自己解释，不用去别处找。

/** 分格形状：bleed = 可以超出画布 */
export const SHAPES = [
    {
        value: 'rect',
        label: '矩形',
        phrase: 'rectangular panel',
    },
    {
        value: 'slant-top',
        label: '斜切上边',
        phrase: 'panel with a slanted top edge',
    },
    {
        value: 'slant-side',
        label: '斜切侧边',
        phrase: 'panel with a slanted side edge',
    },
    {
        value: 'bleed-top',
        label: '出血·上',
        phrase: 'panel bleeding off the top edge, no border',
        bleed: true,
    },
    {
        value: 'bleed-bottom',
        label: '出血·下',
        phrase: 'panel bleeding off the bottom edge, no border',
        bleed: true,
    },
    {
        value: 'bleed-left',
        label: '出血·左',
        phrase: 'panel bleeding off the left edge, no border',
        bleed: true,
    },
    {
        value: 'bleed-right',
        label: '出血·右',
        phrase: 'panel bleeding off the right edge, no border',
        bleed: true,
    },
    {
        value: 'bleed-all',
        label: '满版',
        phrase: 'full-bleed panel, no border',
        bleed: true,
    },
    {
        value: 'circle',
        label: '圆形',
        phrase: 'circular panel',
    },
];

/** 边框 */
export const FRAMES = [
    {
        value: 'border',
        label: '描边',
        phrase: 'crisp black panel border',
    },
    {
        value: 'none',
        label: '无边',
        phrase: 'no border',
    },
    { value: 'thick', label: '粗边', phrase: 'heavy black panel border' },
];

/** 机位 / 景别 */
export const CAMERAS = [
    { value: 'eye', label: '平视', phrase: 'eye-level shot' },
    { value: 'high', label: '俯视', phrase: 'high-angle shot looking down' },
    { value: 'low', label: '仰视', phrase: 'low-angle shot looking up' },
    { value: 'wide', label: '全景', phrase: 'wide establishing shot' },
    { value: 'medium', label: '中景', phrase: 'medium shot' },
    { value: 'close', label: '特写', phrase: 'close-up' },
    { value: 'xclose', label: '大特写', phrase: 'extreme close-up' },
    { value: 'ots', label: '过肩', phrase: 'over-the-shoulder shot' },
    {
        value: 'dutch',
        label: '荷兰角',
        phrase: 'dutch angle with a tilted horizon',
    },
];

/**
 * 画风：整页总基调。
 * phrase 进 summary 开头（只写一次，靠语序影响后面所有 item），meta 进 summary.meta。
 */
export const STYLES = [
    {
        value: 'mono',
        label: '黑白网点',
        meta: [
            'comic',
            'multi_panel',
            'digital_painting',
            'monochrome',
            'japanese manga page',
        ],
        phrase: 'STRICTLY BLACK AND WHITE MANGA PAGE, ONE-COLOUR PRINT. Black ink lines on bare white paper, grey screentone dot patterns only. ZERO COLOUR: no flesh colour, no skin tone, no colour wash, no colour glow. Skin is flat pale GREY halftone with black line shading. Shadows are dense black crosshatching; highlights are untouched white paper.',
    },
    {
        value: 'color',
        label: '彩色',
        meta: [
            'comic',
            'multi_panel',
            'digital_painting',
            'full color',
            'japanese manga page',
        ],
        phrase: 'High-taste, fully colored vertical 2D digital painting comic, clean ink lineart with soft muted colouring.',
    },
    {
        value: 'sketch',
        label: '线稿',
        meta: ['comic', 'multi_panel', 'digital_painting', 'monochrome'],
        phrase: 'High-taste, vertical 2D manga lineart, black ink lines only on white paper, no tone, no colour.',
    },
    {
        value: 'real',
        label: '真实',
        meta: ['photorealistic', 'real human', 'live action', 'cinematic', 'multi_panel'],
        phrase:
            'PHOTOREALISTIC LIVE-ACTION MANGA PAGE. Photographed on a real set with real human actors: natural skin with visible pores and fine hairs, real fabric, real props, practical lighting with soft shadows, shallow depth of field, subtle photographic grain, true-to-life anatomy and hands. Every image inside the panels is a photograph, composited into the manga page layout.',
    },
    {
        value: '3d',
        label: '3D',
        meta: ['3d render', 'cgi', 'stylized 3d', 'cinematic', 'multi_panel'],
        phrase:
            'STYLIZED 3D RENDERED MANGA PAGE. Rendered in a modern 3D engine: physically based materials, subsurface-scattered skin, soft studio lighting, real depth of field, clean anti-aliased edges, fine surface detail, subtle ambient occlusion, rounded volumetric forms with true depth and thickness. Every image inside the panels is a 3D render, composited into the manga page layout.',
    },
];

/**
 * 角色参考人设图（半身 + 三视图）的版式与提示词模板。
 * 按项目默认画风（STYLES）生成；黑白 / 线稿会把颜色词换成明度词，避免出彩色。
 */
export const REFERENCE_SHEET = {
    size: [1248, 832],
    intro:
        'Character reference sheet on a plain white background. Four separate drawings of the same character arranged side by side with clear space between them: one large front-facing upper-body portrait on the left, and three full-body turnaround views (front view, side view, back view) on the right. No panel borders, no frames, no text, no labels, no watermark. Neutral standing pose, arms slightly away from the body, calm neutral expression, consistent hair, face and body proportions across all four drawings.',
    identityLead: 'The character is {identity}.',
    views: [
        {
            key: 'half',
            bbox: [32, 48, 504, 800],
            caption:
                'Large front-facing upper-body portrait from the head to the hips of the same character, {subject}, calm neutral expression, shoulders and collarbone visible.',
        },
        {
            key: 'front',
            bbox: [520, 80, 748, 780],
            caption:
                'Full-body front view of the same character standing straight, facing the viewer, arms slightly away from the sides, legs together, full figure from head to feet, {subject}.',
        },
        {
            key: 'side',
            bbox: [764, 80, 992, 780],
            caption:
                'Full-body side profile view of the same character standing straight, facing left, arms at the sides, full figure from head to feet, {subject}.',
        },
        {
            key: 'back',
            bbox: [1008, 80, 1216, 780],
            caption:
                'Full-body back view of the same character standing straight, arms at the sides, full figure from head to feet, {subject}.',
        },
    ],
    styleCaptions: {
        mono: 'STRICTLY MONOCHROME MANGA CHARACTER REFERENCE SHEET, black ink lineart on bare white paper, grey screentone dot patterns only, ZERO COLOUR: no colour wash, no colour glow, no skin colour, no coloured highlights.',
        color: 'FULL COLOUR ANIME CHARACTER REFERENCE SHEET, clean ink lineart with soft digital colouring, plain white background.',
        sketch: 'MONOCHROME MANGA CHARACTER REFERENCE SHEET, black ink lineart only on bare white paper, no tone, no colour.',
        real: 'PHOTOREALISTIC LIVE-ACTION CHARACTER REFERENCE SHEET, a real person photographed on a plain white studio background with natural skin and real fabric, soft even studio lighting, sharp focus, consistent appearance across all four photos.',
        '3d': 'STYLIZED 3D CHARACTER REFERENCE SHEET, rendered in a modern 3D engine with physically based materials and soft studio lighting, plain white background.',
    },
    styleMeta: {
        mono: 'monochrome manga',
        color: 'full color anime illustration',
        sketch: 'monochrome lineart',
        real: 'photorealistic',
        '3d': 'stylized 3d render',
    },
    /** 黑白 / 线稿把颜色词换成明度词（最长的短语优先匹配） */
    monoColorWords: {
        'dark green': 'dark',
        'light green': 'light',
        'dark brown': 'dark',
        'light brown': 'medium-dark',
        'dark blue': 'dark',
        'light blue': 'light',
        'dark grey': 'dark',
        'light grey': 'light',
        'dark gray': 'dark',
        'light gray': 'light',
        amber: 'light',
        golden: 'light',
        gold: 'light',
        silver: 'pale',
        blonde: 'pale',
        blond: 'pale',
        cream: 'pale',
        ivory: 'pale',
        beige: 'pale',
        peach: 'pale',
        pink: 'pale',
        lavender: 'pale',
        lilac: 'pale',
        tan: 'medium-dark',
        brown: 'dark',
        green: 'dark',
        blue: 'dark',
        navy: 'dark',
        purple: 'dark',
        violet: 'dark',
        indigo: 'dark',
        red: 'dark',
        crimson: 'dark',
        scarlet: 'dark',
        maroon: 'dark',
        burgundy: 'dark',
        orange: 'medium-dark',
        yellow: 'light',
        teal: 'dark',
        turquoise: 'medium-dark',
        cyan: 'light',
        emerald: 'dark',
        olive: 'dark',
        aqua: 'light',
        azure: 'light',
        magenta: 'dark',
        fuchsia: 'dark',
        copper: 'dark',
        bronze: 'dark',
        brass: 'dark',
        charcoal: 'dark',
        rose: 'dark',
    },
};

/**
 * 文字载体。尾巴方向不再由字段指定：气泡形态只由 kind 决定，
 * 位置和说话人写进 desc（例：in the TOP LEFT of PANEL ONE, SPOKEN BY CHARACTER ONE - SHION）。
 */
export const BUBBLES = [
    {
        value: 'speech',
        label: '对话',
        phrase: 'white oval speech bubble, thin black outline, single tail',
    },
    {
        value: 'speech-notail',
        label: '对话·无指向',
        // 说话人不在画面里、或不想让尾巴指人时用：无尾巴、无指向
        phrase: 'white oval speech bubble, thin black outline, no tail, no point',
    },
    {
        value: 'tall',
        label: '细长竖椭圆',
        phrase: 'tall narrow vertical oval speech bubble, smooth outline, single tail, white fill, black outline',
    },
    {
        value: 'rounded',
        label: '圆角矩形',
        phrase: 'vertical rounded rectangle speech bubble, smooth rounded corners, single tail, white fill, black outline',
    },
    {
        value: 'shout',
        label: '喊叫',
        phrase: 'jagged explosion speech bubble, sharp triangular spikes, loud shout bubble, single tail, white fill, black outline',
    },
    {
        value: 'burst',
        label: '毛刺爆裂',
        // 整圈密密的放射状毛刺（参考「トゲトゲ吹き出し / 爆発吹き出し」）
        phrase: 'radial spiky speech bubble, dense short black spikes around the edge, sharp emphasis, white fill, black outline',
    },
    {
        value: 'shock-lines',
        label: '集中线',
        // 只有一圈手绘放射线包围文字，没有实心气泡（参考「集中線 / 放射線」）
        phrase: 'hand-drawn black radial shock lines surrounding the text, spiky concentration lines, no speech bubble outline',
    },
    {
        value: 'whisper',
        label: '小声',
        phrase: 'small white speech bubble, tail of tiny circles, black outline',
    },
    {
        value: 'whisper-dashed',
        label: '虚线耳语',
        phrase: 'small speech bubble with a dotted outline, dotted border, whisper bubble, white fill, black outline',
    },
    {
        value: 'tremble',
        label: '颤抖',
        phrase: 'wavy irregular speech bubble, shaky trembling outline, uneven edges, white fill, black outline',
    },
    {
        value: 'thought',
        label: '内心',
        phrase: 'cloud-shaped thought bubble, scalloped edges, small circle chain, no pointed tail, white fill, black outline',
    },
    {
        value: 'heart',
        label: '心之声',
        phrase: 'dashed-outline speech bubble with a small heart shape, white fill, black outline',
    },
    {
        value: 'cracked',
        label: '破碎气泡',
        phrase: 'cracked broken speech bubble, fractured outline, broken pieces, weak voice, white fill, black outline',
    },
    {
        value: 'robot',
        label: '机械多边形',
        phrase: 'angular polygonal speech bubble, geometric edges, robot voice bubble, sharp corners, no rounded curves, white fill, black outline',
    },
    {
        value: 'electronic',
        label: '电子音',
        phrase: 'rectangular speech bubble with small spikes, electronic voice bubble, noisy electric effect, square corners, white fill, black outline',
    },
    {
        value: 'narration',
        label: '旁白·白框',
        // 压在细节多的画面上也能读清，日漫常见的白底小方框
        phrase: 'plain white rectangular narration box, thin black border, no tail',
    },
    {
        value: 'narration-bare',
        label: '旁白·裸字',
        // 无框：字直接压在画面上，靠白色描边浮起来
        phrase: 'narration printed directly on artwork, no box, thin white outline',
    },
    {
        value: 'sfx',
        label: '拟声词',
        phrase: 'manga sound effect, hand-lettered',
    },
];

/** 原生 item 的 MOSS label，格式固定三种 */
export const MOSS_LABELS = [
    { value: 'object', label: 'object' },
    { value: 'character', label: 'character' },
    { value: 'text', label: 'text' },
];

// ---------------------------------------------------------------- 角色
// 角色格只认「这是谁」（ref）、可选「哪个变种」（variant）、「这一格画什么」（desc，作者写全），
// 以及外貌提示词放哪（castAt：当前格 / 页面级 summary，默认页面级）。
// 外貌存在项目的角色表里，用来拼 summary 末尾的角色表；
// 本页角色由 page.cast 单独配置（不受角色框绑定）；summary 的角色表来自两个独立来源：
//   page.cast（右栏「本页角色」）+ castAt 是页面级的 character 框，按 ref|variant 去重。
// 「基础外貌 + 变种外貌」的合并在 core 里做完再送进来，这里只读合并后的 look。
// 这个文件不知道项目/存档长什么样，通过 resolveCharacter 回调取。

/** summary 角色表里的一行：名字 + 外貌（基础 + 变种，由 core 合并好再给过来） */
function castLine(entry, resolveCharacter) {
    const char = resolveCharacter
        ? resolveCharacter(entry.ref, entry.variant)
        : null;
    return {
        name: char?.name || entry.ref || 'character',
        text: String(char?.look || '').trim(),
    };
}

// ---------------------------------------------------------------- 句子模板
// 编译器里所有会进提示词的固定句式；{xxx} 是占位符。

export const SNIPPETS = {
    panelCount: 'The page is divided into {n} {panels}. {order}',
    readingOrder: 'Panels are read RIGHT TO LEFT, top to bottom.',
    textLock:
        'This page has exactly {panels} panel(s) and exactly {texts} text element(s). Render ONLY the text listed below, with the exact wording given. Do NOT invent any additional dialogue, speech bubble, caption, sound effect or lettering, and do not fill empty space with text — any text that is not listed is an error.',
    bubbleRule:
        'Dialogue uses white speech bubbles with tails, thoughts use white cloud bubbles with no tail, explosive or shocked lines use spiky burst bubbles or radiating shock-line bursts, and narration sits in a small plain white rectangular caption box. Every bubble and caption box stays INSIDE one panel and never crosses a panel border.',
    noLettering:
        'This page contains NO lettering at all: no speech bubbles, no captions, no sound effects, no text of any kind.',
};

const fill = (template, vars = {}) =>
    String(template || '').replace(/\{(\w+)\}/g, (match, key) =>
        vars[key] !== undefined ? String(vars[key]) : match,
    );

// ---------------------------------------------------------------- 修图
// 编辑模型（图生图）只接「不改大布局的小修」：作者/AI 只写改哪里，
// 这句包装负责把「其余别动」说死。空请求返回空串，由调用方报错。
//
// 画面上涂鸦/框选之后，标记本身会画进参考图，mark 句式负责说明「只改标出来的地方」；
// tools / swatches 是弹窗工具栏用的词表，跟句子一起放在这里，改文件即生效。

export const EDIT = {
    wrapper:
        '在这张漫画里{request}。没提到的部分保持原样：格子排列、气泡位置和形状、气泡里的文字一个字都不改，画风不变。',
    marked: '在这张漫画里，只改图中{marks}标出来的地方：{request}。这些标记只是给你指位置，不要把标记画进画面。标出的区域以外一律保持原样：格子排列、气泡位置和形状、气泡里的文字一个字都不改，画风不变。',
    /** 涂鸦工具：value 进数据，label 是界面按钮，name 是拼进提示词的说法 */
    tools: [
        { value: 'rect', label: '方框', name: '方框' },
        { value: 'ellipse', label: '圆圈', name: '圆圈' },
        { value: 'brush', label: '画笔', name: '涂鸦' },
    ],
    /** 预设颜色：value 进数据，hex 是画上去的颜色，label 是拼进提示词的说法 */
    swatches: [
        { value: 'red', label: '红', hex: '#e11d48' },
        { value: 'orange', label: '橙', hex: '#ea580c' },
        { value: 'green', label: '绿', hex: '#16a34a' },
        { value: 'blue', label: '蓝', hex: '#2563eb' },
        { value: 'purple', label: '紫', hex: '#7c3aed' },
        { value: 'black', label: '黑', hex: '#111827' },
    ],
};

/** 标记 → 「红色方框和蓝色涂鸦」 */
export function describeMarks(marks) {
    const list = Array.isArray(marks) ? marks : [];
    const seen = new Set();
    const parts = [];
    for (const mark of list) {
        const tool = EDIT.tools.find((item) => item.value === mark?.tool);
        const swatch = EDIT.swatches.find((item) => item.value === mark?.color);
        if (!tool) continue;
        const phrase = swatch
            ? `${swatch.label}色${tool.name}`
            : `彩色${tool.name}`;
        if (seen.has(phrase)) continue;
        seen.add(phrase);
        parts.push(phrase);
    }
    if (!parts.length) return '';
    return parts.join('和');
}

export function buildEditPrompt({ request, marks } = {}) {
    const text = String(request || '')
        .trim()
        .replace(/[。.]+$/, '');
    if (!text) return '';
    const label = describeMarks(marks);
    if (label) return fill(EDIT.marked, { request: text, marks: label });
    return fill(EDIT.wrapper, { request: text });
}

// ---------------------------------------------------------------- 辅助

/** 面板格：只用来数格数，不参与编号 */
function panelsOf(page) {
    return (page.items || []).filter((item) => PANEL_KEYS.has(item.type));
}

/** 竖排 / 横排描述 */
function textLayoutOf(page, item) {
    const vertical =
        typeof item.vertical === 'boolean'
            ? item.vertical
            : page.vertical !== false;
    return vertical
        ? 'vertical lettering, columns read right to left'
        : 'horizontal lettering';
}

/** 一条文字的形态描述：只有形态，位置、说话人、留边都写在 desc 里 */
function bubblePhrase(bubble) {
    // 清空类型（""）时不拼气泡形态；不写才回退到默认的 speech
    if (bubble?.kind === '') return '';
    return (pick(BUBBLES, bubble?.kind) || pick(BUBBLES, 'speech')).phrase;
}

const styleOf = (page) => pick(STYLES, page.style) || pick(STYLES, 'mono');

// ---------------------------------------------------------------- 页面字段

export const PAGE = [
    // scene 是整页的自由文本，会拼进 summary；
    // note 只给人看，不进提示词——和 item 上的 note 一个意思。
    {
        key: 'style',
        type: 'enum',
        label: '画风',
        options: STYLES,
        default: 'mono',
    },
    { key: 'vertical', type: 'bool', label: '全局竖排', default: true },
    {
        key: 'scene',
        type: 'longtext',
        label: '场景',
        placeholder: '这一页发生在哪里、什么氛围',
    },
    {
        key: 'note',
        type: 'longtext',
        label: '备注',
        placeholder: '只给自己看，不进提示词',
    },
    {
        key: 'summaryMeta',
        type: 'tags',
        label: '画面元标签',
        placeholder: '留空 = 用画风自带的；英文短词',
        advanced: true,
    },
    {
        key: 'summaryCaption',
        type: 'longtext',
        label: '整页描述覆盖',
        placeholder: '留空 = 自动拼；填了就整段替换（包括角色表）',
        advanced: true,
    },
];

// ---------------------------------------------------------------- item 类型

/**
 * 所有格子共用的字段（native 是基础格子，其他类型都继承这一组）。
 *   note     备注，中文，只给人看，不进提示词
 *   caption  整段覆盖：填了就用它当产物 caption，自动拼的那套全部让位
 *   tags / palette  原样透传
 * 后三个标了 advanced：右栏默认收在「高级选项」里，不占版面。
 */
const BASE_FIELDS = [
    {
        key: 'note',
        type: 'longtext',
        label: '备注',
        placeholder: '只给自己看，不进提示词',
    },
    {
        key: 'caption',
        type: 'longtext',
        label: '整段描述覆盖',
        placeholder: '填了就替换自动拼的画面描述',
        advanced: true,
    },
    { key: 'tags', type: 'tags', label: '标签', advanced: true },
    { key: 'palette', type: 'palette', label: '配色板', advanced: true },
];

export const TYPES = [
    {
        key: 'panel',
        label: '面板',
        role: 'panel',
        fields: [
            {
                key: 'desc',
                type: 'longtext',
                label: '画面描述',
                placeholder: '开头写 PANEL 编号和位置',
                required: true,
            },
            {
                key: 'camera',
                type: 'enum',
                label: '机位',
                options: CAMERAS,
                default: 'medium',
                clearable: true,
                canvas: true,
            },
            {
                key: 'shape',
                type: 'enum',
                label: '形状',
                options: SHAPES,
                default: 'rect',
                clearable: true,
                canvas: true,
            },
            {
                key: 'frame',
                type: 'enum',
                label: '边框',
                options: FRAMES,
                default: 'border',
                clearable: true,
            },
            ...BASE_FIELDS,
        ],
        compile({ item, page }) {
            const shape = pick(SHAPES, item.shape);
            const parts = [shape?.phrase];
            if (!shape?.bleed) parts.push(pick(FRAMES, item.frame)?.phrase);
            if (item.camera) parts.push(pick(CAMERAS, item.camera)?.phrase);

            const body = (item.desc || '').trim();
            if (body) parts.push(body);

            return {
                label: 'object',
                caption: parts.filter(Boolean).join(', '),
            };
        },
    },
    {
        key: 'character',
        label: '角色',
        fields: [
            {
                key: 'ref',
                type: 'enum',
                label: '角色',
                required: true,
                canvas: true,
                options: ({ characters }) =>
                    (characters || []).map((char) => ({
                        value: char.id,
                        label: char.note
                            ? `${char.name} · ${char.note}`
                            : char.name,
                    })),
                hint: ({ characters }) =>
                    (characters || []).length
                        ? ''
                        : '项目还没有角色，点顶栏「角色表」添加。',
            },
            {
                key: 'variant',
                type: 'enum',
                label: '变种',
                canvas: true,
                // 角色框里的变种只影响这一格的外貌；本页角色表由右栏「本页角色」单独配置
                options: ({ item, characters }) => {
                    const owner = (characters || []).find(
                        (char) => char.id === item?.ref,
                    );
                    return (owner?.variants || []).map((variant) => ({
                        value: variant.id,
                        label: variant.note
                            ? `${variant.name} · ${variant.note}`
                            : variant.name,
                    }));
                },
                hint: ({ item, characters }) => {
                    if (!item?.ref) return '先选角色，再选变种。';
                    const owner = (characters || []).find(
                        (char) => char.id === item.ref,
                    );
                    if (!owner) return '';
                    return (owner.variants || []).length
                        ? ''
                        : `「${owner.name}」还没有变种，点顶栏「角色表」添加。`;
                },
            },
            {
                key: 'desc',
                type: 'longtext',
                label: '这一格的画面',
                placeholder: '编号 + 名字 + 位置 + 姿势',
                required: true,
            },
            {
                key: 'castAt',
                type: 'enum',
                label: '角色提示词位置',
                options: [
                    { value: 'item', label: '当前' },
                    { value: 'summary', label: '页面级' },
                ],
                default: 'summary',
                hint: '当前：外貌拼进这一格；页面级：外貌进整页 summary（自动去重）。和「本页角色」互不影响。',
            },
            ...BASE_FIELDS,
        ],
        compile({ item, page, resolveCharacter }) {
            // 这一格的文案由作者写全（外貌在角色表里，summary 会自动带上）；没写就不出图
            const body = String(item.desc || '')
                .trim()
                .replace(/[.。]+$/, '');
            if (!item.ref || !body) return null;
            // castAt = item（当前）：把角色外貌直接拼进这一格的 caption；
            // 页面级（默认）不拼进格子，由 buildSummary 统一进 summary 角色表
            const inline =
                item.castAt === 'item' && resolveCharacter
                    ? String(
                          resolveCharacter(item.ref, item.variant)?.look || '',
                      ).trim()
                    : '';
            return {
                label: 'character',
                caption: inline ? `${body}. ${inline}.` : `${body}.`,
            };
        },
    },
    {
        key: 'bubble',
        label: '气泡',
        fields: [
            { key: 'text', type: 'longtext', label: '文字', required: true },
            {
                key: 'kind',
                type: 'enum',
                label: '类型',
                options: BUBBLES,
                default: 'speech',
                clearable: true,
                canvas: true,
            },
            {
                key: 'desc',
                type: 'longtext',
                label: '位置与说话人',
                placeholder: '例如：in PANEL TWO, SPOKEN BY CHARACTER ONE - SHION',
            },
            ...BASE_FIELDS,
        ],
        compile({ item, page }) {
            const parts = [bubblePhrase(item)];
            if (item.desc) parts.push(String(item.desc));
            parts.push(textLayoutOf(page, item));
            return {
                label: 'text',
                caption: parts.filter(Boolean).join(', '),
                ...(item.text ? { text: item.text } : {}),
            };
        },
    },
    {
        key: 'native',
        label: '原生',
        fields: [
            {
                key: 'label',
                type: 'enum',
                label: '类型',
                options: MOSS_LABELS,
                default: 'object',
                canvas: true,
            },
            {
                key: 'text',
                type: 'longtext',
                label: '文字',
                placeholder: '类型选 text 时必填',
            },
            ...BASE_FIELDS,
        ],
        compile({ item }) {
            return {
                label: item.label || 'object',
                caption: item.caption || '',
                ...(item.text ? { text: item.text } : {}),
            };
        },
    },
];

// ---------------------------------------------------------------- 整页 summary

/** 算作面板格数的类型：按 role 标记，不认具体 key */
const PANEL_KEYS = new Set(
    TYPES.filter((type) => type.role === 'panel').map((type) => type.key),
);

export function buildSummary({ page, items, resolveCharacter }) {
    const style = styleOf(page);
    const panels = panelsOf(page);
    const texts = items.filter((item) => item.label === 'text');
    const parts = [style.phrase];

    if (panels.length > 0) {
        parts.push(
            fill(SNIPPETS.panelCount, {
                n: panels.length,
                panels: panels.length === 1 ? 'panel' : 'panels',
                order: SNIPPETS.readingOrder,
            }),
        );
    }

    if (texts.length > 0) {
        parts.push(
            fill(SNIPPETS.textLock, {
                panels: panels.length,
                texts: texts.length,
            }),
        );
        parts.push(SNIPPETS.bubbleRule);
    } else {
        parts.push(SNIPPETS.noLettering);
    }

    if (page.scene) parts.push(page.scene);

    // 角色表（summary）：两个独立来源合并后按 ref|variant 去重
    //   1. page.cast（右栏「本页角色」）
    //   2. castAt 是页面级（默认）的 character 框；当前格（item）不进来
    // 手写 summaryCaption 时整段覆盖，下面这些都不追加。
    const castEntries = [];
    if (Array.isArray(page.cast)) castEntries.push(...page.cast);
    for (const item of page.items || []) {
        if (item?.type !== 'character' || !item.ref) continue;
        if (item.castAt === 'item') continue;
        castEntries.push({ ref: item.ref, variant: item.variant || '' });
    }
    const cast = [];
    const seen = new Set();
    for (const entry of castEntries) {
        if (!entry?.ref) continue;
        const key = `${entry.ref}|${entry.variant || ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        cast.push(castLine(entry, resolveCharacter));
    }
    const castBlock = cast.length
        ? `<|character_list|>\nCHARACTERS IN THIS PAGE (each one appears only inside its own box):\n${cast
              .map(
                  (char) =>
                      `- ${char.name}${char.text ? `: ${char.text}` : ''}`,
              )
              .join('\n')}\n<|/character_list|>`
        : '';
    if (castBlock) parts.push(castBlock);

    const meta =
        Array.isArray(page.summaryMeta) && page.summaryMeta.length
            ? page.summaryMeta
            : style.meta;
    const override = String(page.summaryCaption || '').trim();

    return {
        meta,
        canvas:
            panels.length > 1 || texts.length > 1 ? 'multi_panel' : 'single',
        caption: override || parts.filter(Boolean).join('\n\n'),
    };
}

// ---------------------------------------------------------------- 查询
// 消费方（core / web）直接 import 这些函数和上面的数据，不再经过管理器。

export function pageField(key) {
    return PAGE.find((field) => field.key === key) || null;
}

export function itemType(key) {
    return TYPES.find((type) => type.key === key) || null;
}

export function fieldsOf(typeKey) {
    return itemType(typeKey)?.fields || [];
}

export function fieldOf(typeKey, fieldKey) {
    return fieldsOf(typeKey).find((field) => field.key === fieldKey) || null;
}

/**
 * 一个枚举字段的可选项。
 * `options` 既可以是数组，也可以是函数 `(ctx) => 选项数组`——
 * ctx = { item, page, characters, ... }，由调用方（网页 / 画布）传进来。
 * 角色、变种这类「选项来自项目数据」的字段就靠这个动态拼，不用为它们单开字段类型。
 */
export function optionsOf(field, ctx) {
    const raw = field?.options;
    if (typeof raw === 'function') return raw(ctx || {}) || [];
    return Array.isArray(raw) ? raw : [];
}

/** 字段下面那行灰色提示（字符串或 (ctx) => 字符串，返回空串就不显示） */
export function fieldHint(field, ctx) {
    const raw = field?.hint;
    if (!raw) return '';
    return String((typeof raw === 'function' ? raw(ctx || {}) : raw) || '');
}

/** 某个枚举字段的某个值对应的整项（含 label / phrase 等） */
export function optionOf(field, value, ctx) {
    if (!field) return null;
    return (
        optionsOf(field, ctx).find((option) => option.value === value) || null
    );
}

export function optionLabel(field, value, ctx) {
    return optionOf(field, value, ctx)?.label ?? value;
}

/** 类型上的某个枚举字段取值 → 选项 */
export function typeOption(typeKey, fieldKey, value, ctx) {
    return optionOf(fieldOf(typeKey, fieldKey), value, ctx);
}

/** 画布左上角标签：只有 canvas: true 的字段才出现 */
export function canvasLabel(item, index = 0, ctx = {}) {
    const type = itemType(item.type);
    if (!type) return item.type || '';
    const scope = { ...ctx, item };
    const parts = [];
    for (const field of type.fields) {
        if (!field.canvas) continue;
        const raw = item[field.key];
        if (raw === undefined || raw === null || raw === '') continue;
        if (Array.isArray(raw) && !raw.length) continue;
        parts.push(
            field.type === 'enum'
                ? optionLabel(field, raw, scope)
                : String(raw),
        );
    }
    const head = type.label + (type.key === 'panel' ? index + 1 : '');
    return parts.length ? `${head} · ${parts.join(' / ')}` : head;
}

export default {
    name: 'manga',
    page: PAGE,
    types: TYPES,
    snippets: SNIPPETS,
    buildSummary,
    buildEditPrompt,
};
