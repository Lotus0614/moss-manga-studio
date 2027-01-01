// 编辑页：左页序 / 中画布 + 工作台 / 右属性面板。
// 页面是单层 items；快捷键 Delete 删除、Ctrl+C/V 复制粘贴、Ctrl+Z 撤销。

import {
  html,
  Fragment,
  api,
  apiPost,
  apiPut,
  apiDelete,
  go,
  useState,
  useEffect,
  useRef,
  useMemo,
  toast,
  cls,
  isTypingTarget,
  setApp,
  useApp,
  useMediaQuery,
  useLayoutEffect,
} from '../lib.mjs';
import Canvas from '../components/canvas.mjs';
import PagePanel from '../components/page-panel.mjs';
import ItemForm from '../components/item-form.mjs';
import { TYPES, itemType } from '../../config/manga.mjs';
import { PromptPanel, HistoryPanel } from '../components/workbench.mjs';
import EditModal from '../components/edit-modal.mjs';
import { BottomNav, Button, FormField, Icon, IconButton, Modal, PanelHead, Segmented, Select } from '../components/ui.mjs';
import { exportLongImage, exportPdf, exportZip, pagesInRange, EXPORT_QUALITY_OPTIONS } from '../components/export.mjs';
import { compilePage } from '../../core/compile.mjs';
import { scaleCanvasSize } from '../../core/manga-doc.mjs';
import { useLivePage } from '../realtime.mjs';
import { openDock, trackTask, useTaskForPage } from '../tasks.mjs';
import { createItem } from '../../core/manga-doc.mjs';

// 格子底色的不透明度：存在浏览器里，所有页面、下次打开都沿用
const FILL_ALPHA_KEY = 'moss.fillAlpha';
const DEFAULT_FILL_ALPHA = 0.5;
// 左侧工作台的收起状态也记在浏览器里
const WB_COLLAPSED_KEY = 'moss.wbCollapsed';

function readWbCollapsed() {
  try {
    return localStorage.getItem(WB_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

function readFillAlpha() {
  try {
    const raw = localStorage.getItem(FILL_ALPHA_KEY);
    const value = Number(raw);
    if (raw !== null && Number.isFinite(value) && value >= 0 && value <= 1) return value;
  } catch {
    /* 隐私模式读不了就用默认值 */
  }
  return DEFAULT_FILL_ALPHA;
}

export default function EditorPage({ projectId, pageId, config, onOpenSettings }) {
  const [project, setProject] = useState(null);
  // 角色表由「角色表」弹窗维护，存完走 app.project；这里以最新的那份为准
  const liveProject = useApp().project;
  const currentProject = liveProject && liveProject.slug === projectId ? liveProject : project;
  const characters = currentProject?.characters || [];
  const [pages, setPages] = useState([]);
  const [pagesLoaded, setPagesLoaded] = useState(false);
  const [page, setPage] = useState(null);
  const [versions, setVersions] = useState([]);
  // 修图真正会拿来当参考的那一版（永远是渲染版，由服务端算好）
  const [editBase, setEditBase] = useState(null);
  // 推荐从哪一版改（渲染版），只是提示
  const [current, setCurrent] = useState('');
  const [selection, setSelection] = useState(null);
  const [tab, setTab] = useState('prompt');
  const [fitScale, setFitScale] = useState(0.55);
  const [zoom, setZoom] = useState(1);
  const [showBoxes, setShowBoxes] = useState(true);
  const [dockCollapsed, setDockCollapsedState] = useState(readWbCollapsed);
  // 工具栏「视图」是 hover 展开的小面板：缩放 / 底色 / 网格
  const [viewOpen, setViewOpen] = useState(false);
  const viewTimer = useRef(null);
  const [grid, setGrid] = useState(4);
  const [fillAlpha, setFillAlphaState] = useState(readFillAlpha);
  const [showExport, setShowExport] = useState(false);
  // 导出范围：页码，两端都含
  const [exportRange, setExportRange] = useState({ from: 1, to: 1 });
  const [exporting, setExporting] = useState(false);
  // 导出形式：长图 PNG / 每页一张 PDF / 每页一张 PNG 的 ZIP；PDF 才有密码，密码只在内存里
  const [exportKind, setExportKind] = useState('pdf');
  const [exportPassword, setExportPassword] = useState('');
  const [exportQuality, setExportQuality] = useState('0.85');
  // 修图：点按钮开弹窗，弹窗里画框/涂鸦 + 写指令（也可不走模型直接应用涂鸦）
  const [editOpen, setEditOpen] = useState(false);
  const [uploading, setUploading] = useState(false);

  // 窄屏（≤900px）编辑器：画布常驻，其余三栏以底部抽屉滑出，用底部导航切换
  const isNarrow = useMediaQuery('(max-width: 900px)');
  const [mobilePanel, setMobilePanel] = useState(null); // null | 'pages' | 'history' | 'prompt' | 'inspect'
  const [showAdd, setShowAdd] = useState(false);
  const [multiSelect, setMultiSelect] = useState(false);
  const [panMode, setPanMode] = useState(false);
  // 「生成」右侧下拉小面板：出图分辨率倍数滑块（0.5–4，默认 1，步进 0.25）；只改 renderScale，不改画布与排版框
  const [resMenuOpen, setResMenuOpen] = useState(false);
  const resMenuRef = useRef(null);
  useEffect(() => {
    if (!resMenuOpen) return;
    const onDown = (e) => {
      if (resMenuRef.current && !resMenuRef.current.contains(e.target)) setResMenuOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setResMenuOpen(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [resMenuOpen]);
  const zoomAnchorRef = useRef(null);

  const uploadInputRef = useRef(null);
  const stageRef = useRef(null);
  const pageRef = useRef(null);
  const saveTimer = useRef(null);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  // 页面文件的 mtime：判断存档里这一页是不是被外部改过
  const pageMtimeRef = useRef(0);
  const createdFirst = useRef(false);
  const history = useRef([]);
  const clipboard = useRef(null);
  const railListRef = useRef(null);

  useEffect(() => {
    pageRef.current = page;
  }, [page]);

  // 直接刷新到第 38 页时，把左栏里的当前页滚进视野——不然还得手动翻
  useEffect(() => {
    const list = railListRef.current;
    if (!list) return;
    const current = list.querySelector('.pg.on');
    if (!current) return;
    const outer = list.getBoundingClientRect();
    const box = current.getBoundingClientRect();
    // 还没布局出来（宽高为 0）就别算了，否则会滚到一个奇怪的位置
    if (!outer.height || !box.height) return;
    // 已经在视野里就一动不动，免得遮住用户自己翻到的位置
    if (box.top >= outer.top && box.bottom <= outer.bottom) return;
    list.scrollTop += box.top - outer.top - (outer.height - box.height) / 2;
  }, [page?.id, pages.length]);

  // Agent / CLI 改完存档后自动跟上：比页面 mtime，本地有未保存改动就等保存完再拉
  const flushLive = useLivePage({
    projectId,
    pageId,
    pageRef,
    dirtyRef,
    savingRef,
    mtimeRef: pageMtimeRef,
    reloadPage: (id) => reloadPage(id),
    reloadVersions: (id) => reloadVersions(id),
    refreshProject: () => loadProject(),
    refreshPages: () => refreshPages(),
  });

  function setFillAlpha(value) {
    setFillAlphaState(value);
    try {
      localStorage.setItem(FILL_ALPHA_KEY, String(value));
    } catch {
      /* 存不了就只在本次会话里生效 */
    }
  }

  function setDockCollapsed(value) {
    setDockCollapsedState(value);
    try {
      localStorage.setItem(WB_COLLAPSED_KEY, value ? '1' : '0');
    } catch {
      /* 同上 */
    }
  }

  // 「视图」面板：鼠标移到上面就展开，移开稍等再收，免得来回穿缝隙时闪
  function openView() {
    if (viewTimer.current) clearTimeout(viewTimer.current);
    viewTimer.current = null;
    setViewOpen(true);
  }

  function scheduleCloseView() {
    if (viewTimer.current) clearTimeout(viewTimer.current);
    viewTimer.current = setTimeout(() => setViewOpen(false), 180);
  }

  useEffect(() => () => viewTimer.current && clearTimeout(viewTimer.current), []);

  /** 项目变了（Agent 改角色表、项目设置）时也要跟上 */
  function loadProject() {
    return api(`/api/projects/${projectId}`)
      .then((proj) => {
        setProject(proj);
        setApp({ project: proj });
        return proj;
      })
      .catch(() => null);
  }

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const proj = await api(`/api/projects/${projectId}`);
        if (!alive) return;
        setProject(proj);
        setApp({ project: proj });
        const data = await api(`/api/projects/${projectId}/pages`);
        if (!alive) return;
        setPages(data.pages || []);
        setPagesLoaded(true);
      } catch (err) {
        toast(err.message, 'bad');
      }
    })();
    return () => {
      alive = false;
    };
  }, [projectId]);

  useEffect(() => {
    if (!pageId) return;
    let alive = true;
    api(`/api/projects/${projectId}/pages/${pageId}`)
      .then((data) => {
        if (!alive) return;
        setPage(data.page);
        pageRef.current = data.page;
        setVersions(data.versions || []);
        setCurrent(data.current || '');
        setEditBase(data.editBase || null);
        pageMtimeRef.current = Number(data.mtime || 0);
        setApp({ page: data.page });
        setSelection(null);
        history.current = [];
        dirtyRef.current = false;
        savingRef.current = false;
      })
      .catch((err) => toast(err.message, 'bad'));
    return () => {
      alive = false;
    };
  }, [projectId, pageId]);

  useEffect(() => {
    if (!pagesLoaded || pageId || !project || createdFirst.current) return;
    if (!pages.length) {
      createdFirst.current = true;
      apiPost(`/api/projects/${projectId}/pages`, {})
        .then((doc) => go(`/p/${projectId}/p/${doc.id}`))
        .catch((err) => toast(err.message, 'bad'));
    } else {
      go(`/p/${projectId}/p/${pages[0].id}`);
    }
  }, [project, pages, pagesLoaded, pageId, projectId]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || !page) return;
    const fit = () => {
      const pad = isNarrow ? 20 : 48;
      const w = el.clientWidth - pad;
      const h = el.clientHeight - pad;
      setFitScale(Math.max(0.12, Math.min(w / page.size[0], h / page.size[1])));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [page?.size?.[0], page?.size?.[1], page, isNarrow]);

  // 切回宽屏时收起窄屏专属浮层，避免残留状态
  useEffect(() => {
    if (!isNarrow) {
      setMobilePanel(null);
      setShowAdd(false);
      setMultiSelect(false);
    }
  }, [isNarrow]);

  // 视图 popover 点击外部关闭（触屏没有移出 hover 事件）
  useEffect(() => {
    if (!viewOpen) return;
    const onDown = (e) => {
      if (e.target?.closest?.('.view-menu')) return;
      setViewOpen(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [viewOpen]);

  /** 缩放到目标 zoom 倍率，保持 clientX/clientY 下的画布点不动（双指捏合与 Ctrl 滚轮共用） */
  function zoomTo(nextZoom, clientX, clientY) {
    const stage = stageRef.current;
    const paper = stage?.querySelector('.page-frame .paper');
    if (stage && paper) {
      const sr = stage.getBoundingClientRect();
      const pr = paper.getBoundingClientRect();
      const vx = clientX !== undefined ? clientX - (sr.left + stage.clientLeft) : stage.clientWidth / 2;
      const vy = clientY !== undefined ? clientY - (sr.top + stage.clientTop) : stage.clientHeight / 2;
      const ax = clientX !== undefined ? clientX : pr.left + pr.width / 2;
      const ay = clientY !== undefined ? clientY : pr.top + pr.height / 2;
      zoomAnchorRef.current = {
        nx: pr.width ? (ax - pr.left) / pr.width : 0.5,
        ny: pr.height ? (ay - pr.top) / pr.height : 0.5,
        vx,
        vy,
      };
    }
    setZoom((prev) => {
      const raw = typeof nextZoom === 'function' ? nextZoom(prev) : nextZoom;
      return Math.min(4, Math.max(0.3, raw));
    });
  }

  useLayoutEffect(() => {
    const anchor = zoomAnchorRef.current;
    zoomAnchorRef.current = null;
    if (!anchor) return;
    const stage = stageRef.current;
    const paper = stage?.querySelector('.page-frame .paper');
    if (!stage || !paper) return;
    const sr = stage.getBoundingClientRect();
    const pr = paper.getBoundingClientRect();
    const curX = pr.left + anchor.nx * pr.width - (sr.left + stage.clientLeft);
    const curY = pr.top + anchor.ny * pr.height - (sr.top + stage.clientTop);
    stage.scrollLeft += curX - anchor.vx;
    stage.scrollTop += curY - anchor.vy;
  }, [zoom]);

  // Ctrl / ⌘ + 滚轮以光标为中心缩放（原生 passive:false 才能真正拦截浏览器整页缩放）
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !page) return;
    const onWheel = (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomTo((prev) => prev * (e.deltaY < 0 ? 1.12 : 1 / 1.12), e.clientX, e.clientY);
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [page?.id, zoom]);

  // ---- 快捷键
  useEffect(() => {
    const onKey = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      // 正在打字就把快捷键让回去：Ctrl+Z 撤销刚打的字，别撤销画布上的格子
      if (isTypingTarget(e.target)) return;

      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'c') {
        copySelected();
        return;
      }
      if (mod && e.key.toLowerCase() === 'v') {
        paste();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const ids = idsOfSelection();
        if (ids.length) {
          e.preventDefault();
          removeItems(ids);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selection]);

  function refreshPages() {
    api(`/api/projects/${projectId}/pages`)
      .then((data) => {
        setPages(data.pages || []);
        setPagesLoaded(true);
      })
      .catch(() => {});
  }

  /** 只刷新版本相关状态（不动页面内容，免得冲掉没保存的编辑） */
  function reloadVersions(id) {
    return api(`/api/projects/${projectId}/pages/${id}`)
      .then((data) => {
        setVersions(data.versions || []);
        setCurrent(data.current || '');
        setEditBase(data.editBase || null);
      })
      .catch(() => {});
  }

  /** 打开修图弹窗前先确认基准版本：换过历史版本时，弹窗里的图必须跟着换 */
  async function openEdit() {
    if (!page || generating) return;
    await reloadVersions(page.id);
    setEditOpen(true);
  }

  function reloadPage(id) {
    return api(`/api/projects/${projectId}/pages/${id}`)
      .then((data) => {
        setPage(data.page);
        pageRef.current = data.page;
        setVersions(data.versions || []);
        setCurrent(data.current || '');
        setEditBase(data.editBase || null);
        pageMtimeRef.current = Number(data.mtime || 0);
      })
      .catch(() => {});
  }

  /** selection 统一形状：{ kind, id, ids }，id 是主选中项，ids 是全部选中 */
  function select(next) {
    if (!next) return setSelection(null);
    const ids = Array.isArray(next.ids) && next.ids.length ? next.ids : [next.id];
    setSelection({ kind: next.kind, id: next.id || ids[ids.length - 1], ids });
  }

  // ---- 修改与历史
  function snapshot() {
    const cur = pageRef.current;
    if (!cur) return;
    dirtyRef.current = true;
    const json = JSON.stringify(cur);
    if (history.current[history.current.length - 1] === json) return;
    history.current.push(json);
    if (history.current.length > 80) history.current.shift();
  }

  function mutate(updater) {
    const cur = pageRef.current;
    if (!cur) return;
    snapshot();
    const next = typeof updater === 'function' ? updater(cur) : { ...cur, ...updater };
    pageRef.current = next;
    setPage(next);
    scheduleSave();
  }

  /** 拖拽过程中只更新视图，不进历史；list 是 [{ id, bbox }] */
  function updateBbox(list) {
    const cur = pageRef.current;
    if (!cur || !list?.length) return;
    const map = new Map(list.map((one) => [one.id, one.bbox]));
    const next = { ...cur, items: cur.items.map((it) => (map.has(it.id) ? { ...it, bbox: map.get(it.id) } : it)) };
    pageRef.current = next;
    setPage(next);
  }

  function undo() {
    const snap = history.current.pop();
    if (!snap) {
      toast('没有可撤销的操作');
      return;
    }
    const prev = JSON.parse(snap);
    pageRef.current = prev;
    setPage(prev);
    setSelection(null);
    saveNow();
  }

  function copySelected() {
    const cur = pageRef.current;
    const items = idsOfSelection()
      .map((id) => cur?.items.find((it) => it.id === id))
      .filter(Boolean)
      .map((it) => JSON.parse(JSON.stringify(it)));
    if (!items.length) return;
    clipboard.current = items;
    toast(items.length > 1 ? `已复制 ${items.length} 项` : `已复制${itemType(items[0].type)?.label || '项'}`);
  }

  function paste() {
    const src = clipboard.current;
    if (!src?.length) return;
    const created = src.map((one) => {
      const { id, ...rest } = one;
      return createItem(one.type, {
        ...rest,
        bbox: [one.bbox[0] + 24, one.bbox[1] + 24, one.bbox[2] + 24, one.bbox[3] + 24],
      });
    });
    mutate((cur) => ({ ...cur, items: [...cur.items, ...created] }));
    select({ kind: created[0].type, id: created[created.length - 1].id, ids: created.map((it) => it.id) });
    setTimeout(saveNow, 60);
  }

  /** 当前选中的 id 列表（单选也返回单元素数组） */
  function idsOfSelection() {
    if (!selection) return [];
    if (Array.isArray(selection.ids) && selection.ids.length) return selection.ids;
    return selection.id ? [selection.id] : [];
  }

  function scheduleSave() {
    dirtyRef.current = true;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(saveNow, 600);
  }

  async function saveNow() {
    const cur = pageRef.current;
    if (!cur) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    savingRef.current = true;
    try {
      const saved = await apiPut(`/api/projects/${projectId}/pages/${cur.id}`, { ...cur, replaceItems: true });
      pageRef.current = saved;
      pageMtimeRef.current = Number(saved.mtime || pageMtimeRef.current || 0);
      dirtyRef.current = false;
      refreshPages();
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      savingRef.current = false;
      // 保存期间攒下的外部更新，现在可以取了
      flushLive();
    }
  }

  function toggleResMenu() {
    setResMenuOpen((open) => !open);
  }

  const compiled = useMemo(() => {
    if (!page) return null;
    try {
      return compilePage(page, currentProject);
    } catch (err) {
      return { json: '', warnings: [{ level: 'error', code: 'compile', message: err.message }], stats: {} };
    }
  }, [page, currentProject]);

  async function generate() {
    if (!page || generating) return;
    if (!config?.workflow?.name) {
      toast('还没有工作流：在设置里粘贴 ComfyUI「导出 (API)」的 JSON，或让 Agent 用 workflow save 导入', 'bad');
      onOpenSettings?.();
      return;
    }
    try {
      const res = await apiPost(`/api/projects/${projectId}/pages/${page.id}/render`, {});
      trackTask(res.task);
      openDock();
      toast(`已提交生成任务 · 第 ${page.index} 页`);
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  /** 修图：弹窗里框好区域、写好指令，交给编辑模型，改完存新版本 */
  async function startEdit({ prompt: request, overlay, marks }) {
    if (!page || !request || generating) return;
    try {
      const res = await apiPost(`/api/projects/${projectId}/pages/${page.id}/edit`, {
        prompt: request,
        ...(overlay ? { overlay, marks } : {}),
      });
      trackTask(res.task);
      openDock();
      setEditOpen(false);
      toast(`已提交修图任务 · 第 ${page.index} 页`);
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  /** 不走修图模型：把弹窗里合成好的涂鸦图直接存成新版本并设为当前采用 */
  async function applyDoodle({ overlay }) {
    if (!page || !overlay) return;
    try {
      const data = await apiPost(`/api/projects/${projectId}/pages/${page.id}/apply-doodle`, { overlay });
      setVersions(data.versions || []);
      setCurrent(data.current || '');
      setEditBase(data.editBase || null);
      refreshPages();
      setEditOpen(false);
      toast(`已直接应用涂鸦版（${data.versionId || ''}），历史里可切回`);
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  /** 画布上方「上传」：先在前端读尺寸校验（须与本页画布完全一致），再交服务端复核落盘为新版本 */
  async function uploadPageImage(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !page || uploading || generating) return;
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type || '')) {
      toast('上传只支持 PNG / JPEG / WebP 图片', 'bad');
      return;
    }
    const [expectedW, expectedH] = page.size;
    const dataUrl = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    });
    if (!dataUrl) {
      toast('读不到图片文件内容', 'bad');
      return;
    }
    const dims = await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
    if (!dims || !dims.w || !dims.h) {
      toast('图片无法解析，请换一张有效图片', 'bad');
      return;
    }
    if (dims.w !== expectedW || dims.h !== expectedH) {
      toast(`图片尺寸为 ${dims.w}×${dims.h}，与本页画布 ${expectedW}×${expectedH} 不一致，请上传相同尺寸的图片`, 'bad');
      return;
    }
    setUploading(true);
    try {
      const data = await apiPost(`/api/projects/${projectId}/pages/${page.id}/upload`, { data: dataUrl, name: file.name });
      setVersions(data.versions || []);
      setCurrent(data.current || '');
      setEditBase(data.editBase || null);
      refreshPages();
      toast(`已上传 ${dims.w}×${dims.h} 图片并设为当前采用（${data.versionId || '新版本'}）`);
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      setUploading(false);
    }
  }

  async function addPage() {
    try {
      const doc = await apiPost(`/api/projects/${projectId}/pages`, {});
      refreshPages();
      go(`/p/${projectId}/p/${doc.id}`);
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  async function removePage() {
    if (!page) return;
    if (!confirm(`删除第 ${page.index} 页？这一页的所有历史版本会一起删除，其余页面页码会自动重排。`)) return;
    const wasDirty = dirtyRef.current;
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    dirtyRef.current = false;
    const at = pages.findIndex((p) => p.id === page.id);
    const target = pages[at + 1] || pages[at - 1] || null;
    try {
      await apiDelete(`/api/projects/${projectId}/pages/${page.id}`);
      refreshPages();
      go(target ? `/p/${projectId}/p/${target.id}` : `/p/${projectId}`);
    } catch (err) {
      if (wasDirty) scheduleSave();
      toast(err.message, 'bad');
    }
  }

  async function pickVersion(id) {
    setCurrent(id);
    try {
      await apiPost(`/api/projects/${projectId}/versions/current`, { id, pageId: page.id });
      // 换版本要顺带刷新 editBase，否则打开修图弹窗还是拿旧的那张图
      await reloadVersions(page.id);
      refreshPages();
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  /** 把某个历史版本的版面 items 应用到当前页；只恢复版面，不改页面/项目设置 */
  async function applyVersion(id) {
    const cur = pageRef.current;
    if (!cur) return;
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const before = JSON.stringify(cur);
    try {
      const data = await apiPost(`/api/projects/${projectId}/versions/apply`, { id, pageId: cur.id });
      // 把应用前的版面压进撤销栈，Ctrl+Z 可以退回去
      if (history.current[history.current.length - 1] !== before) {
        history.current.push(before);
        if (history.current.length > 80) history.current.shift();
      }
      const nextPage = data.page;
      pageRef.current = nextPage;
      setPage(nextPage);
      setVersions(data.versions || []);
      setCurrent(data.current || '');
      setEditBase(data.editBase || null);
      pageMtimeRef.current = Number(data.mtime || 0);
      dirtyRef.current = false;
      savingRef.current = false;
      setSelection(null);
      setApp({ page: nextPage });
      refreshPages();
      toast(`已应用 ${id} 的版面`);
    } catch (err) {
      if (dirtyRef.current) scheduleSave();
      toast(err.message, 'bad');
    }
  }

  async function deleteVersion(id) {
    if (!page) return;
    if (!confirm(`删除版本 ${id}？删除后不能恢复。`)) return;
    try {
      const data = await apiDelete(`/api/projects/${projectId}/versions/${id}`);
      setVersions(data.versions || []);
      setCurrent(data.current || '');
      setEditBase(data.editBase || null);
      refreshPages();
      toast(`已删除版本 ${id}`);
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  async function collectExportItems(from, to) {
    const items = [];
    for (const p of pagesInRange(pages, from, to)) {
      const data = await api(`/api/projects/${projectId}/pages/${p.id}`);
      const list = (data.versions || []).filter((v) => v.page === p.id);
      const picked = list.find((v) => v.id === data.current) || list.slice(-1)[0];
      if (picked) items.push({ image: picked.image, index: p.index, title: p.title });
    }
    return items;
  }

  /** 打开导出弹窗：范围默认整本 */
  function openExport() {
    const indexes = pages.map((p) => Number(p.index)).filter(Number.isFinite);
    setExportRange({
      from: indexes.length ? Math.min(...indexes) : 1,
      to: indexes.length ? Math.max(...indexes) : 1,
    });
    setShowExport(true);
  }

  /** 导出文件名：项目名 + 页码范围，避免不同区间导出互相覆盖 */
  function exportName(from, to) {
    const base = project?.name || 'chapter';
    if (from === to) return `${base} p${String(from).padStart(2, '0')}`;
    return `${base} p${String(from).padStart(2, '0')}-p${String(to).padStart(2, '0')}`;
  }

  /** 导出：按弹窗里选的格式和页码走，PDF 才带密码 */
  async function doExport() {
    const from = Math.min(exportRange.from, exportRange.to);
    const to = Math.max(exportRange.from, exportRange.to);
    setExporting(true);
    try {
      const items = await collectExportItems(from, to);
      if (exportKind === 'long') await exportLongImage(items, exportName(from, to), { quality: exportQuality });
      else if (exportKind === 'zip') await exportZip(items, exportName(from, to), { quality: exportQuality });
      else await exportPdf(items, exportName(from, to), { password: exportPassword, quality: exportQuality });
      setShowExport(false);
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      setExporting(false);
    }
  }

  if (!page) return html`<div class="page-scroll"><div class="container">载入中…</div></div>`;

  const warnings = compiled?.warnings || [];
  const errors = warnings.filter((w) => w.level === 'error');
  const warns = warnings.filter((w) => w.level === 'warn');
  const selectedIds = idsOfSelection();
  const multi = selectedIds.length > 1;
  const selected = selection ? page.items.find((it) => it.id === selection.id) : null;
  const version = versions.find((v) => v.id === current) || versions.slice(-1)[0];
  const image = version?.image || '';
  // 本页的生成状态由任务队列决定（store 里是服务器镜像）
  const pageTask = useTaskForPage(page?.id);
  const generating = Boolean(pageTask && (pageTask.status === 'queued' || pageTask.status === 'running'));
  const editing = Boolean(generating && pageTask.kind === 'edit');
  const queuedHere = Boolean(generating && pageTask.status === 'queued');
  const canEdit = Boolean(config?.edit?.name);
  const scale = fitScale * zoom;

  function addItem(type) {
    if (type === 'character' && !characters.length) {
      toast('项目还没有角色：点顶栏「角色表」先添加', 'bad');
      return;
    }
    const def = itemType(type);
    const patch = {};
    for (const f of def?.fields || []) {
      if (f.default !== undefined) patch[f.key] = f.default;
      else if (f.type === 'tags' || f.type === 'palette') patch[f.key] = [];
    }
    const bbox = type === 'bubble' ? [400, 140, 680, 320] : type === 'native' ? [40, 40, 400, 160] : type === 'character' ? [40, 900, 300, 1240] : [40, 420, 728, 780];
    const item = createItem(type, { bbox, ...(type === 'bubble' ? { text: '新台词' } : {}), ...patch });
    mutate((cur) => ({ ...cur, items: [...cur.items, item] }));
    select({ kind: item.type, id: item.id });
    if (type === 'character') toast('在右栏选一下这是谁');
    setTimeout(saveNow, 60);
  }

  function removeItems(ids) {
    const drop = new Set(ids);
    if (!drop.size) return;
    mutate((cur) => ({ ...cur, items: cur.items.filter((it) => !drop.has(it.id)) }));
    setSelection(null);
    setTimeout(saveNow, 60);
  }

  function removeItem(id) {
    removeItems([id]);
  }

  function patchItem(id, patch) {
    mutate((cur) => ({ ...cur, items: cur.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) }));
  }

  // ------------------------------------------------ 左侧工作台（提示词 / 历史）
  // 收起后只剩一列竖排页签，点哪个就展开并切过去。
  const TABS = [
    ['prompt', '提示词'],
    ['history', '历史'],
  ];

  function tabBadge(key) {
    if (key === 'prompt') {
      if (errors.length) return html`<span class="badge">${errors.length}</span>`;
      if (warns.length) return html`<span class="badge warn">${warns.length}</span>`;
      return null;
    }
    if (key === 'history') return html`<span class="badge warn">${versions.length}</span>`;
    return null;
  }

  function openTab(key) {
    setTab(key);
    setDockCollapsed(false);
  }

  const workbenchBody =
    tab === 'prompt'
      ? html`<${PromptPanel} compiled=${compiled} warnings=${warnings} page=${page} />`
      : html`<${HistoryPanel}
          versions=${versions}
          current=${current}
          onPick=${(id) => { pickVersion(id); if (isNarrow) setMobilePanel(null); }}
          onApply=${applyVersion}
          onDelete=${deleteVersion}
        />`;

  // 导出弹窗用的一行摘要：选了多少页、有没有没图会被跳过
  const exportSorted = [...pages].sort((a, b) => a.index - b.index);
  const exportPicked = pagesInRange(exportSorted, exportRange.from, exportRange.to);
  const exportWithImage = exportPicked.filter((p) => p.cover).length;
  const exportMissing = exportPicked.length - exportWithImage;
  const exportSummary = exportWithImage
    ? `将导出 ${exportWithImage} 页${exportMissing ? `（${exportMissing} 页还没图，会跳过）` : ''}`
    : exportPicked.length
      ? '这段页码里还没有图'
      : '这个范围里没有页面';
  const exportPageOptions = exportSorted.map((p) => ({
    value: p.index,
    label: `第 ${p.index} 页${p.title ? ` · ${p.title}` : ''}`,
  }));

  // 窄屏底栏导航：点一下滑出对应抽屉，再点一下（或点画布遮罩）收起
  function onBottomNav(key) {
    if (key === 'add') {
      setMobilePanel(null);
      setShowAdd(true);
      return;
    }
    if (key === 'history' || key === 'prompt') setTab(key);
    setMobilePanel((prev) => (prev === key ? null : key));
  }

  const sortedPages = [...pages].sort((a, b) => a.index - b.index);
  const pagePos = sortedPages.findIndex((p) => p.id === page.id);
  const prevPage = pagePos > 0 ? sortedPages[pagePos - 1] : null;
  const nextPage = pagePos >= 0 && pagePos < sortedPages.length - 1 ? sortedPages[pagePos + 1] : null;
  const wbOpenMobile = mobilePanel === 'history' || mobilePanel === 'prompt';

  return html`<div class=${cls('editor', isNarrow && 'is-narrow')}>
    ${isNarrow && mobilePanel
      ? html`<div class="m-sheet-mask" onClick=${() => setMobilePanel(null)}></div>`
      : null}

    <aside class=${cls('rail', mobilePanel === 'pages' && 'm-open')}>
      <${PanelHead} class="rail-head" title="页面" count=${pages.length}>
        <${IconButton} class="m-only-icon" icon="x" label="关闭页面列表" variant="ghost" onClick=${() => setMobilePanel(null)} />
      </${PanelHead}>
      <div class="rail-list" ref=${railListRef}>
        ${pages.map(
          (p) => html`<div class=${cls('pg', p.id === page.id && 'on')} key=${p.id} onClick=${() => { go(`/p/${projectId}/p/${p.id}`); if (isNarrow) setMobilePanel(null); }}>
            <span class="n">${String(p.index).padStart(2, '0')}</span>
            <div class="thumb">
              ${p.cover ? html`<img src=${p.cover} alt="" loading="lazy" />` : html`<span class="ghost">${p.items}项</span>`}
            </div>
          </div>`
        )}
      </div>
      <div class="rail-foot">
        <${Button} size="sm" class="grow" icon="plus" onClick=${addPage}>新页</${Button}>
        <${IconButton} icon="trash" label="删除当前页" variant="danger" size="sm" onClick=${removePage} />
      </div>
    </aside>

    ${!isNarrow && dockCollapsed
      ? html`<aside class="wb collapsed">
          <button class="wb-expand" title="展开工作台" aria-label="展开工作台" onClick=${() => setDockCollapsed(false)}>
            <${Icon} name="chevron-right" size=${16} />
          </button>
          ${TABS.map(
            ([key, label]) => html`<div
              class=${cls('wb-vtab', tab === key && 'on')}
              key=${key}
              title=${`展开并切到${label}`}
              onClick=${() => openTab(key)}
            >
              <span class="vt">${label}</span>
              ${tabBadge(key)}
            </div>`
          )}
        </aside>`
      : html`<aside class=${cls('wb', wbOpenMobile && 'm-open')}>
          <div class="wb-head">
            ${TABS.map(
              ([key, label]) => html`<div class=${cls('tab', tab === key && 'on')} key=${key} onClick=${() => setTab(key)}>
                ${label}${tabBadge(key)}
              </div>`
            )}
            <div class="spacer"></div>
            ${isNarrow
              ? html`<${IconButton} icon="x" label="关闭" variant="ghost" onClick=${() => setMobilePanel(null)} />`
              : html`<button class="wb-fold" title="收起工作台" aria-label="收起工作台" onClick=${() => setDockCollapsed(true)}>
                  <${Icon} name="chevron-left" size=${16} />
                </button>`}
          </div>
          <div class="wb-body">${workbenchBody}</div>
          <div class="wb-foot" title=${version ? version.id : '还没有生成过'}>
            ${version ? `当前 ${version.id}` : '还没有生成过'}
          </div>
        </aside>`}

    <section class="work">
      <div class="work-head">
        <div class="m-only-flex page-switch">
          <${IconButton} icon="chevron-left" label="上一页" title="上一页" variant="ghost" disabled=${!prevPage} onClick=${() => prevPage && go(`/p/${projectId}/p/${prevPage.id}`)} />
          <${IconButton} icon="chevron-right" label="下一页" title="下一页" variant="ghost" disabled=${!nextPage} onClick=${() => nextPage && go(`/p/${projectId}/p/${nextPage.id}`)} />
        </div>
        <input
          class="input page-title"
          value=${page.title || ''}
          placeholder=${`第 ${page.index} 页`}
          onInput=${(e) => mutate({ title: e.currentTarget.value })}
        />
        <span class="meta">${page.size[0]}×${page.size[1]} · ${page.items.length} 项</span>
        ${errors.length
          ? html`<span class="tag bad" title="页面有校验错误，点开底部「提示词」查看">${errors.length} 错</span>`
          : warns.length
            ? html`<span class="tag">${warns.length} 提醒</span>`
            : null}
        <div class="spacer"></div>
        <div class="head-group actions">
          <${IconButton} icon="undo" label="撤销" title="撤销 (Ctrl+Z)" variant="ghost" onClick=${undo} />
          <${Button} variant="ghost" icon="download" iconOnlyMobile=${true} onClick=${openExport}>导出</${Button}>
          <input
            ref=${uploadInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            style="display:none"
            onChange=${uploadPageImage}
          />
          <${Button}
            variant="ghost"
            icon="upload"
            iconOnlyMobile=${true}
            disabled=${generating || uploading}
            title=${`上传一张与页面画布相同尺寸（${page.size[0]}×${page.size[1]}）的图片作为本页当前采用图`}
            onClick=${() => uploadInputRef.current?.click()}
          >${uploading ? '上传中…' : '上传'}</${Button}>
          <${Button}
            class="edit-cta"
            icon="wand"
            iconOnlyMobile=${true}
            disabled=${generating || !editBase}
            title=${editBase
              ? `修 ${editBase.id} 这一版（可框选交模型，或直接应用涂鸦）${canEdit ? '' : '；当前未配置修图模型，仅可用涂鸦直出'}`
              : '这一页还没有图'}
            onClick=${openEdit}
          >
            ${editing ? '修图中…' : '修图'}
          </${Button}>
          <div class="gen-split" ref=${resMenuRef}>
            <${Button}
              variant="primary"
              class="gen-main"
              icon="sparkles"
              disabled=${errors.length > 0 || generating}
              onClick=${generate}
            >
              ${generating && !editing ? (queuedHere ? '排队中' : '生成中…') : '生成'}
            </${Button}>
            <${Button}
              variant="primary"
              class=${cls('gen-caret', resMenuOpen && 'open')}
              title="调整本页分辨率（等比缩放画布和所有框）"
              aria-label="调整本页分辨率"
              onClick=${toggleResMenu}
            >
              <${Icon} name="chevron-down" size=${14} />
            </${Button}>
            ${resMenuOpen
              ? html`<div class="head-pop res-pop" onClick=${(e) => e.stopPropagation()}>
                  <div class="res-pop-head">
                    <span>出图分辨率倍率</span>
                    <b>${Number((Number(page.renderScale) || 1).toFixed(2))}×</b>
                  </div>
                  <input
                    type="range"
                    min="0.5"
                    max="4"
                    step="0.25"
                    value=${Number(page.renderScale) || 1}
                    disabled=${generating}
                    onInput=${(e) => mutate({ renderScale: Number(e.currentTarget.value) })}
                    onChange=${() => saveNow()}
                  />
                  <div class="res-pop-scale"><span>0.5×</span><span>1×</span><span>4×</span></div>
                  <div class="res-pop-tip">
                    ${(() => {
                      const factor = Number(page.renderScale) || 1;
                      let target = page.size;
                      try {
                        target = scaleCanvasSize(page.size, factor);
                      } catch {
                        target = page.size;
                      }
                      return factor === 1
                        ? `出图 ${target[0]}×${target[1]}（原尺寸）`
                        : `出图 ${target[0]}×${target[1]} · 画布不变`;
                    })()}
                  </div>
                </div>`
              : null}
          </div>
        </div>
      </div>

      <div class="stage-wrap">
        <div
          class="stage"
          ref=${stageRef}
          onPointerDown=${(e) => {
            // 触屏点在画布外空白处交给浏览器原生滚动，避免手动滚动和原生惯性叠加
            if (e.target !== e.currentTarget || e.pointerType === 'touch') return;
            const el = e.currentTarget;
            const start = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
            const move = (ev) => {
              el.scrollLeft = start.left - (ev.clientX - start.x);
              el.scrollTop = start.top - (ev.clientY - start.y);
            };
            const up = () => {
              window.removeEventListener('pointermove', move);
              window.removeEventListener('pointerup', up);
            };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
          }}
        >
          <${Canvas}
            page=${page}
            image=${image}
            fillAlpha=${fillAlpha}
            showBoxes=${showBoxes}
            grid=${grid}
            scale=${scale}
            multiSelect=${multiSelect}
            panMode=${panMode}
            selection=${selection}
            characters=${characters}
            onSelect=${select}
            onBegin=${snapshot}
            onChange=${updateBbox}
            onCommit=${saveNow}
            onPinchZoom=${(factor, cx, cy, dx, dy) => {
              const stage = stageRef.current;
              if (stage) {
                stage.scrollLeft -= dx;
                stage.scrollTop -= dy;
              }
              zoomTo((prev) => prev * factor, cx, cy);
            }}
          />
        </div>

        <div class="canvas-tools">
          <${IconButton}
            class="canvas-box-toggle"
            icon=${showBoxes ? 'eye' : 'eye-off'}
            label=${showBoxes ? '隐藏布局框' : '显示布局框'}
            title=${showBoxes ? '隐藏布局框' : '显示布局框'}
            variant=${showBoxes ? 'on' : 'ghost'}
            onClick=${() => setShowBoxes((v) => !v)}
          />
          <${IconButton}
            icon="hand"
            label="抓手平移画布"
            title="抓手模式：拖动画面移动视口，不移动框（也可双指捏合缩放）"
            variant=${panMode ? 'on' : 'ghost'}
            onClick=${() => setPanMode((v) => !v)}
          />
          <div class="view-menu" onPointerEnter=${(e) => { if (e.pointerType === 'mouse') openView(); }} onPointerLeave=${(e) => { if (e.pointerType === 'mouse') scheduleCloseView(); }}>
            <button type="button" class=${cls('view-trigger', viewOpen && 'on')} onClick=${() => setViewOpen((v) => !v)}>
              视图<${Icon} name="chevron-down" size=${12} />
            </button>
            ${viewOpen
              ? html`<div class="head-pop">
                  <label class="pop-row">
                    <span>缩放</span>
                    <input type="range" min="0.3" max="3" step="0.05" value=${zoom} onInput=${(e) => zoomTo(Number(e.currentTarget.value))} />
                    <span class="mono small">${Math.round(zoom * 100)}%</span>
                    <button class="btn sm ghost" onClick=${() => { zoomAnchorRef.current = null; setZoom(1); const st = stageRef.current; if (st) { st.scrollLeft = 0; st.scrollTop = 0; } }} title="适应画布">适应</button>
                  </label>
                  <label class="pop-row">
                    <span>底色</span>
                    <input type="range" min="0" max="1" step="0.05" value=${fillAlpha} onInput=${(e) => setFillAlpha(Number(e.currentTarget.value))} />
                    <span class="mono small">${Math.round(fillAlpha * 100)}%</span>
                  </label>
                  <label class="pop-row">
                    <span>网格</span>
                    <${Select}
                      class="view-grid-select"
                      size="sm"
                      value=${grid}
                      options=${[1, 2, 4, 8, 16].map((n) => ({ value: n, label: `${n}px` }))}
                      onChange=${(v) => setGrid(Number(v))}
                    />
                  </label>
                </div>`
              : null}
          </div>
        </div>

        <div class="canvas-ctrl bottom">
          ${TYPES.map(
            (t) => html`<${Button} icon="plus" onClick=${() => addItem(t.key)}>${t.label}</${Button}>`
          )}
        </div>

        ${isNarrow && selection
          ? html`<div class="m-sel-bar">
              <span class="m-sel-name">${multi ? `已选 ${selectedIds.length} 项` : `${itemType(selected?.type)?.label || selected?.type || ''}`}</span>
              <${Button} size="sm" variant="subtle" icon="sliders" onClick=${() => setMobilePanel('inspect')}>属性</${Button}>
              <${IconButton} icon="check" label=${multiSelect ? '退出多选模式' : '开启多选模式（点框加减选）'} title="多选：点框加减选，不拖动" variant=${multiSelect ? 'on' : 'ghost'} onClick=${() => setMultiSelect((v) => !v)} />
              <${IconButton} icon="copy" label="复制选中项" onClick=${copySelected} />
              <${IconButton} icon="trash" label="删除选中项" variant="danger" onClick=${() => removeItems(selectedIds)} />
              <${IconButton} icon="x" label="取消选择" variant="ghost" onClick=${() => { setSelection(null); setMultiSelect(false); }} />
            </div>`
          : null}

        <div class="canvas-hint">
          <span><span class="k">Ctrl</span>滚轮 缩放</span>
          <span><span class="k">Shift</span>点击 多选</span>
          <span><span class="k">Alt</span>点击 穿透</span>
          <span><span class="k">Ctrl</span><span class="k">Z</span>撤销</span>
          <span><span class="k">Del</span>删除</span>
        </div>
      </div>
    </section>

    <aside class=${cls('inspect', mobilePanel === 'inspect' && 'm-open')}>
      <${PanelHead}
        class="inspect-head"
        title=${multi ? `已选 ${selectedIds.length} 项` : selected ? `${itemType(selected.type)?.label || selected.type}属性` : '页面属性'}
      >
        <${IconButton} class="m-only-icon" icon="x" label="关闭面板" variant="ghost" onClick=${() => setMobilePanel(null)} />
      </${PanelHead}>
      <div class="inspect-body">${multi
        ? html`<div class="inspect-card">
            <div class="inspect-card-title">
              已选 ${selectedIds.length} 项
              <span class="count">可整体拖动</span>
            </div>
            <div class="hint">${isNarrow ? '选中底部「多选」后依次点框加减选；取消多选后可在画布整体拖动。' : '直接在画布上拖动即可移动；Shift + 点击加减选，右侧不逐项编辑。'}</div>
            <div class="col" style="gap:4px">
              ${selectedIds.map((id) => {
                const it = page.items.find((one) => one.id === id);
                if (!it) return null;
                return html`<div class=${cls('rowitem', `type-${it.type}`)} key=${id} onClick=${() => select({ kind: it.type, id })}>
                  <span class="row-type">${itemType(it.type)?.label || it.type}</span>
                  <span class="grow ellipsis">${(it.note || it.text || it.desc || it.caption || '（空）').slice(0, 40)}</span>
                </div>`;
              })}
            </div>
            <div class="row">
              <${Button} size="sm" variant="ghost" icon="x" class="grow" onClick=${() => setSelection(null)}>取消选择</${Button}>
              <${Button} size="sm" variant="danger" icon="trash" onClick=${() => removeItems(selectedIds)}>删除</${Button}>
            </div>
          </div>`
        : selected
          ? html`<${ItemForm}
              item=${selected}
              characters=${characters}
              patchItem=${patchItem}
              removeItem=${removeItem}
              onBack=${() => setSelection(null)}
              onCopy=${copySelected}
            />`
          : html`<${PagePanel}
              slug=${projectId}
              page=${page}
              mutate=${mutate}
              setSelection=${select}
              characters=${characters}
              project=${currentProject}
              config=${config}
              selection=${selection}
            />`}</div>
    </aside>

    ${isNarrow
      ? html`<${BottomNav}
          class="m-editor-nav"
          value=${mobilePanel || ''}
          onChange=${onBottomNav}
          items=${[
            { key: 'pages', icon: 'image', label: '页面' },
            { key: 'history', icon: 'refresh', label: '历史' },
            { key: 'add', icon: 'plus', label: '添加', primary: true },
            { key: 'prompt', icon: 'list', label: '提示词', badge: errors.length || '', badgeKind: '' },
            { key: 'inspect', icon: 'sliders', label: '属性', badge: selectedIds.length || '' },
          ]}
        />`
      : null}

    <${Modal}
      open=${showAdd}
      title="添加到当前页"
      placement="bottom"
      class="add-item-modal"
      onClose=${() => setShowAdd(false)}
    >
      <div class="add-type-grid">
        ${TYPES.map(
          (t) => html`<button
            type="button"
            class="add-type-card"
            key=${t.key}
            onClick=${() => { setShowAdd(false); addItem(t.key); setMobilePanel('inspect'); }}
          >
            <${Icon} name="plus" size=${18} />
            <span class="add-type-label">${t.label}</span>
          </button>`
        )}
      </div>
      <${Button}
        variant="ghost"
        icon="copy"
        disabled=${!clipboard.current?.length}
        onClick=${() => { setShowAdd(false); paste(); }}
      >粘贴复制过的元素${clipboard.current?.length ? `（${clipboard.current.length} 项）` : ''}</${Button}>
      <div class="hint">添加后会自动选中，可在弹出的属性面板里填写内容；拖动画布上的框可调整位置。</div>
    </${Modal}>

    <${Modal}
      open=${showExport}
      title="导出"
      onClose=${() => setShowExport(false)}
      closeDisabled=${exporting}
      class="export-modal"
      footer=${html`<${Fragment}>
        <${Button} variant="ghost" disabled=${exporting} onClick=${() => setShowExport(false)}>取消</${Button}>
        <${Button}
          variant="primary"
          icon="download"
          disabled=${exporting || !exportWithImage}
          onClick=${() => doExport()}
        >
          ${exporting ? '导出中…' : '导出'}
        </${Button}>
      </${Fragment}>`}
    >
      <div class="export-range">
        <${FormField} label="起始页">
          <${Select}
            value=${exportRange.from}
            options=${exportPageOptions}
            onChange=${(v) => {
              const from = Number(v);
              setExportRange({ from, to: Math.max(from, exportRange.to) });
            }}
          />
        </${FormField}>
        <${FormField} label="结束页">
          <${Select}
            value=${exportRange.to}
            options=${exportPageOptions}
            onChange=${(v) => {
              const to = Number(v);
              setExportRange({ from: Math.min(exportRange.from, to), to });
            }}
          />
        </${FormField}>
      </div>

      <div class="field">
        <label>导出方式</label>
        <${Segmented}
          value=${exportKind}
          options=${[
            { value: 'pdf', label: 'PDF 每页一张' },
            { value: 'long', label: '单张长图' },
            { value: 'zip', label: 'ZIP 图片包' },
          ]}
          onChange=${setExportKind}
        />
      </div>

      <div class="field">
        <label>压缩画质</label>
        <${Select}
          value=${exportQuality}
          options=${EXPORT_QUALITY_OPTIONS}
          onChange=${setExportQuality}
        />
      </div>

      ${exportKind === 'pdf'
        ? html`<div class="field">
            <label>打开密码（可留空）</label>
            <input
              class="input"
              type="password"
              autocomplete="new-password"
              value=${exportPassword}
              placeholder="留空 = 不加密"
              onInput=${(e) => setExportPassword(e.currentTarget.value)}
            />
          </div>`
        : null}

      <div class="hint">${exportSummary}</div>
    </${Modal}>

    <${EditModal}
      open=${editOpen}
      base=${editBase}
      canEdit=${canEdit}
      onClose=${() => setEditOpen(false)}
      onStart=${startEdit}
      onApplyDoodle=${applyDoodle}
    />
  </div>`;

  // ---------------------------------------------------------------- 页面属性

  // ---------------------------------------------------------------- 工作台

}