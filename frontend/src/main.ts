import './style.css';

/* Top-level coordinator: owns document state, wires all modules together, and
   runs the no-flash startup sequence. */

import { DEFAULT_PREVIEW_FONT, host } from './bridge';
import { mountAppShell, type PaneMode } from './dom';
import { createEditor, type Editor, type EditorMetrics, type ThemeName } from './editor';
import {
  ICON_CHECK,
  ICON_EXPORT,
  ICON_MATH,
  ICON_MAXIMIZE,
  ICON_MODE_EDITOR,
  ICON_MODE_PREVIEW,
  ICON_MODE_SPLIT,
  ICON_NEW,
  ICON_OPEN,
  ICON_REPLACE,
  ICON_RESTORE,
  ICON_SAVE,
  ICON_SEARCH_MD,
  ICON_SETTINGS,
  ICON_THEME_MOON,
  ICON_THEME_SUN,
  ICON_WRAP,
} from './icons';
import { baseName, createModals, type Modals, type StatusKind } from './modals';
import { createCommandPalette, type PaletteItem } from './palette';
import { createPreview, type Preview } from './preview';
import { createRenderScheduler } from './renderScheduler';
import { createTocView } from './tocView';
import type { TocNode } from './toc';

// Keep in sync with settings.MinWindowWidth / settings.MinWindowHeight (Go side).
const MIN_WINDOW_WIDTH = 720;
const MIN_WINDOW_HEIGHT = 520;

const MODE_ORDER: PaneMode[] = ['editor', 'preview', 'split'];

const app = document.getElementById('app');
if (!app) throw new Error('#app container missing from index.html');
const shell = mountAppShell(app);

// Both reads are independent; start them immediately before awaiting setup.
const settingsPromise = Promise.resolve().then(() => host.getSettings());
const startupFilePromise = Promise.resolve().then(() => host.getStartupFile()).catch(() => '');

function applyRootAppearance(theme: ThemeName): void {
  const root = document.documentElement;
  root.dataset.theme = 'mono';
  root.dataset.appearance = theme;
  root.classList.toggle('dark', theme === 'dark');
}

async function init(): Promise<void> {
  const pageLoaded = document.readyState === 'complete'
    ? Promise.resolve()
    : new Promise<void>((resolve) => {
      window.addEventListener('load', () => resolve(), { once: true });
    });

  let currentTheme: ThemeName = 'dark';
  let wrap = true;
  let math = true;
  let currentPreviewFont = DEFAULT_PREVIEW_FONT;
  let initialMaximised = false;
  let lastNormalWidth = Math.max(window.innerWidth || 1280, MIN_WINDOW_WIDTH);
  let lastNormalHeight = Math.max(window.innerHeight || 800, MIN_WINDOW_HEIGHT);

  try {
    const s = await settingsPromise;
    if (s.windowWidth && s.windowWidth >= MIN_WINDOW_WIDTH) lastNormalWidth = s.windowWidth;
    if (s.windowHeight && s.windowHeight >= MIN_WINDOW_HEIGHT) lastNormalHeight = s.windowHeight;
    currentTheme = s.theme === 'light' ? 'light' : 'dark';
    wrap = s.wrap !== false;
    math = s.math !== false;
    currentPreviewFont = s.previewFont || DEFAULT_PREVIEW_FONT;
    initialMaximised = s.windowMaximized === true;
  } catch (err) {
    console.error('init: settings failed', err);
  }

  applyRootAppearance(currentTheme);
  document.documentElement.dataset.windowActive = String(host.windowActive());
  shell.app.classList.toggle('maximised', initialMaximised);
  shell.winMax.innerHTML = initialMaximised ? ICON_RESTORE : ICON_MAXIMIZE;

  // ----------------------------------------------------------------- state

  let currentFile = '';
  let dirty = false;
  let renderVersion = 0;
  let previewCss = '';
  let previewStale = true;
  let windowStateTimer: number | null = null;
  let closePending = false;
  let resizeSyncTimer: number | null = null;
  let activeMode: PaneMode = 'editor';
  let moreMenuOpen = false;
  let dragDepth = 0;

  const isPreviewVisible = (): boolean => !shell.pane.classList.contains('editor-only');

  const currentMode = (): PaneMode => activeMode;

  // --------------------------------------------------------- metrics & status

  function updateMetrics(m: EditorMetrics): void {
    shell.metricCursor.textContent = `Ln ${m.line}, Col ${m.col}`;
    shell.metricWords.textContent = `${m.words} 字`;
    shell.metricLines.textContent = `${m.lines} 行`;
  }

  function reportStatus(text: string, kind: StatusKind): void {
    shell.statusText.textContent = text;
    shell.status.classList.toggle('unsaved', kind === 'unsaved');
    shell.status.classList.toggle('error', kind === 'error');
    shell.status.classList.toggle('stealth', kind === 'ok');
  }

  function setDirty(v: boolean): void {
    shell.dirtyDot.hidden = !v;
    shell.saveBtn.classList.toggle('has-dirty', v);
    shell.status.classList.toggle('unsaved', v);
    shell.status.classList.toggle('stealth', !v);
    shell.status.classList.remove('error');
    if (v) shell.statusText.textContent = '未保存';
    if (dirty === v) return;
    dirty = v;
    void host.setDirty(v);
  }

  // ----------------------------------------------------- sliding mode thumb

  function positionModeThumb(mode: PaneMode, animate = true): void {
    const btn = shell.modeButtons[mode];
    if (!btn) return;
    const x = btn.offsetLeft;
    const w = btn.offsetWidth;
    if (w <= 0) return;
    if (!animate) shell.modeThumb.style.transition = 'none';
    shell.modeThumb.style.width = `${w}px`;
    shell.modeThumb.style.transform = `translateX(${x}px)`;
    if (!animate) {
      void shell.modeThumb.offsetWidth;
      shell.modeThumb.style.transition = '';
    }
  }

  // --------------------------------------------------------------- modules

  const renderScheduler = createRenderScheduler(() => {
    if (isPreviewVisible()) return refreshPreview();
    if (tocView.isDrawerVisible()) tocView.update(editor.getDoc());
  }, 80);

  async function copyToClipboard(text: string): Promise<void> {
    try {
      await host.setClipboard(text);
    } catch {
      await navigator.clipboard?.writeText(text);
    }
  }

  async function cssForTheme(): Promise<string> {
    if (previewCss) return previewCss;
    return host.getCSS();
  }

  function ensureEditorVisibleForSearch(replace: boolean): void {
    if (currentMode() === 'preview') setMode('split');
    if (replace) editor.openReplace();
    else editor.openFind();
  }

  function closeMoreMenu(): void {
    if (!moreMenuOpen) return;
    moreMenuOpen = false;
    shell.moreMenu.hidden = true;
    shell.moreBtn.setAttribute('aria-expanded', 'false');
  }

  // Application shortcuts stay reachable in Editor, Preview and Split modes.
  function handleGlobalKeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape' && moreMenuOpen) {
      e.preventDefault();
      closeMoreMenu();
      shell.moreBtn.focus();
      return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    const plain = !e.shiftKey;
    const isPalette = plain && key === 'k';
    const isSave = plain && key === 's';
    const isOpen = (plain && key === 'o') || (e.shiftKey && key === 'p');
    const isNew = plain && key === 'n';
    const isExport = (plain && key === 'p') || (e.shiftKey && key === 'e');
    const isFind = plain && key === 'f';
    const isReplace = plain && key === 'h';
    if (!isPalette && !isSave && !isOpen && !isNew && !isExport && !isFind && !isReplace) return;

    e.preventDefault();
    closeMoreMenu();

    if (isPalette) {
      if (palette.isOpen()) {
        palette.close();
      } else if (!modals.isAnyOpen()) {
        palette.open();
      }
      return;
    }
    if (modals.isAnyOpen()) return;
    if (isSave) void saveCurrent();
    else if (isOpen) void openFile();
    else if (isNew) void newFile();
    else if (isExport) modals.openExport();
    else if (isFind) ensureEditorVisibleForSearch(false);
    else if (isReplace) ensureEditorVisibleForSearch(true);
  }

  const preview: Preview = createPreview(shell.previewIframe, shell.previewEmpty, {
    copy: copyToClipboard,
    scrollEditorToLine: (line) => { editor.scrollToLine(line); },
    onKeydown: handleGlobalKeydown,
  });

  const editor: Editor = createEditor(shell.editorHost, {
    jumpToPreview: (line) => preview.scrollToLine(line),
    onChange: () => {
      setDirty(true);
      if (!isPreviewVisible()) {
        previewStale = true;
        if (!tocView.isDrawerVisible()) return;
      }
      renderScheduler.schedule();
    },
    onMetrics: updateMetrics,
  }, { theme: currentTheme, wrap });

  const jumpToHeading = (node: TocNode): void => {
    if (currentMode() === 'editor') {
      editor.jumpAndFocusLine(node.line + 1);
      return;
    }
    preview.scrollToLine(node.line + 1);
  };

  const tocView = createTocView(shell, jumpToHeading);

  const modals: Modals = createModals({
    getMarkdown: () => editor.getDoc(),
    getDocumentTitle: () => shell.title.textContent ?? 'untitled',
    getExportBaseName: () => {
      const base = currentFile ? baseName(currentFile).replace(/\.[^/.]+$/, '') : 'untitled';
      return base || 'untitled';
    },
    getTheme: () => currentTheme,
    getWrap: () => wrap,
    getMath: () => math,
    getCurrentThemeCss: () => cssForTheme(),
    setTheme: async (theme) => {
      await host.setTheme(theme);
      applyTheme(theme);
    },
    setWrap: async (on) => {
      await host.setWrap(on);
      applyWrap(on);
    },
    setMath: async (on) => {
      await host.setMath(on);
      applyMath(on);
    },
    applyPreviewFont: (font) => {
      currentPreviewFont = font;
      previewCss = '';
      if (isPreviewVisible()) void refreshPreview();
      else previewStale = true;
    },
    currentPreviewFont: () => currentPreviewFont,
    reportStatus,
  });
  modals.syncSettingsUI();

  function buildCommands(): PaletteItem[] {
    return [
      { id: 'cmd-new', group: '命令', label: '新建文档', shortcut: 'Ctrl+N', icon: ICON_NEW, keywords: 'new create 新建', run: () => { void newFile(); } },
      { id: 'cmd-open', group: '命令', label: '打开文件', shortcut: 'Ctrl+O', icon: ICON_OPEN, keywords: 'open file 打开', run: () => { void openFile(); } },
      { id: 'cmd-save', group: '命令', label: '保存文档', shortcut: 'Ctrl+S', icon: ICON_SAVE, keywords: 'save 保存', run: () => { void saveCurrent(); } },
      { id: 'cmd-export', group: '命令', label: '导出 HTML', shortcut: 'Ctrl+Shift+E', icon: ICON_EXPORT, keywords: 'export html pdf 导出 打印', run: () => modals.openExport() },
      { id: 'cmd-find', group: '命令', label: '查找', shortcut: 'Ctrl+F', icon: ICON_SEARCH_MD, keywords: 'find search 查找 搜索', run: () => ensureEditorVisibleForSearch(false) },
      { id: 'cmd-replace', group: '命令', label: '替换', shortcut: 'Ctrl+H', icon: ICON_REPLACE, keywords: 'replace 替换', run: () => ensureEditorVisibleForSearch(true) },
      { id: 'cmd-mode-editor', group: '命令', label: '切换为编辑视图', icon: ICON_MODE_EDITOR, keywords: 'editor view mode 编辑', run: () => setMode('editor') },
      { id: 'cmd-mode-preview', group: '命令', label: '切换为预览视图', icon: ICON_MODE_PREVIEW, keywords: 'preview view mode 预览', run: () => setMode('preview') },
      { id: 'cmd-mode-split', group: '命令', label: '切换为分栏视图', icon: ICON_MODE_SPLIT, keywords: 'split view mode 分栏', run: () => setMode('split') },
      {
        id: 'cmd-theme',
        group: '命令',
        label: currentTheme === 'dark' ? '切换为浅色主题' : '切换为深色主题',
        icon: currentTheme === 'dark' ? ICON_THEME_SUN : ICON_THEME_MOON,
        keywords: 'theme dark light 主题 深色 浅色',
        run: () => { void toggleTheme(); },
      },
      {
        id: 'cmd-wrap',
        group: '命令',
        label: wrap ? '关闭自动换行' : '开启自动换行',
        icon: ICON_WRAP,
        keywords: 'wrap 换行',
        run: () => { void toggleWrap(); },
      },
      {
        id: 'cmd-math',
        group: '命令',
        label: math ? '关闭公式渲染' : '开启公式渲染',
        icon: ICON_MATH,
        keywords: 'math katex latex 公式',
        run: () => { void toggleMath(); },
      },
      { id: 'cmd-toc', group: '命令', label: tocView.isDrawerVisible() ? '折叠目录' : '展开目录', icon: ICON_MODE_EDITOR, keywords: 'toc outline sidebar 目录 大纲', run: () => shell.tocCollapse.click() },
      { id: 'cmd-settings', group: '命令', label: '打开设置', icon: ICON_SETTINGS, keywords: 'settings preferences 设置 偏好', run: () => modals.openSettings() },
    ];
  }

  const palette = createCommandPalette({
    getCommands: buildCommands,
    getHeadings: () => tocView.getHeadings(),
    onJumpHeading: jumpToHeading,
  });

  // ------------------------------------------------------------- more menu

  type MenuEntry =
    | { sep: true }
    | { sep?: false; label: string; icon: string; shortcut?: string; checked?: boolean; run(): void };

  function buildMenuEntries(): MenuEntry[] {
    return [
      { label: '新建', icon: ICON_NEW, shortcut: 'Ctrl+N', run: () => { void newFile(); } },
      { label: '打开', icon: ICON_OPEN, shortcut: 'Ctrl+O', run: () => { void openFile(); } },
      { label: '保存', icon: ICON_SAVE, shortcut: 'Ctrl+S', run: () => { void saveCurrent(); } },
      { sep: true },
      { label: '查找', icon: ICON_SEARCH_MD, shortcut: 'Ctrl+F', run: () => ensureEditorVisibleForSearch(false) },
      { label: '替换', icon: ICON_REPLACE, shortcut: 'Ctrl+H', run: () => ensureEditorVisibleForSearch(true) },
      { label: '导出 HTML', icon: ICON_EXPORT, shortcut: 'Ctrl+Shift+E', run: () => modals.openExport() },
      { sep: true },
      {
        label: currentTheme === 'dark' ? '浅色主题' : '深色主题',
        icon: currentTheme === 'dark' ? ICON_THEME_SUN : ICON_THEME_MOON,
        run: () => { void toggleTheme(); },
      },
      { label: '自动换行', icon: ICON_WRAP, checked: wrap, run: () => { void toggleWrap(); } },
      { label: '公式渲染', icon: ICON_MATH, checked: math, run: () => { void toggleMath(); } },
      { sep: true },
      { label: '设置', icon: ICON_SETTINGS, run: () => modals.openSettings() },
    ];
  }

  function renderMoreMenu(): void {
    const entries = buildMenuEntries();
    shell.moreMenu.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (const entry of entries) {
      if (entry.sep) {
        const div = document.createElement('div');
        div.className = 'dropdown-sep';
        div.setAttribute('role', 'separator');
        frag.appendChild(div);
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dropdown-item';
      btn.setAttribute('role', entry.checked !== undefined ? 'menuitemcheckbox' : 'menuitem');
      if (entry.checked !== undefined) btn.setAttribute('aria-checked', String(entry.checked));

      const icon = document.createElement('span');
      icon.className = 'dropdown-item-icon';
      icon.innerHTML = entry.icon;

      const label = document.createElement('span');
      label.className = 'dropdown-item-label';
      label.textContent = entry.label;

      btn.append(icon, label);

      if (entry.checked !== undefined) {
        const tick = document.createElement('span');
        tick.className = 'dropdown-item-check';
        tick.innerHTML = entry.checked ? ICON_CHECK : '';
        btn.appendChild(tick);
      } else if (entry.shortcut) {
        const kbd = document.createElement('span');
        kbd.className = 'dropdown-item-shortcut';
        kbd.textContent = entry.shortcut;
        btn.appendChild(kbd);
      }

      btn.addEventListener('click', () => {
        closeMoreMenu();
        entry.run();
      });
      frag.appendChild(btn);
    }
    shell.moreMenu.appendChild(frag);
  }

  function openMoreMenu(): void {
    if (modals.isAnyOpen()) return;
    renderMoreMenu();
    const rect = shell.moreBtn.getBoundingClientRect();
    shell.moreMenu.hidden = false;
    shell.moreMenu.style.top = `${rect.bottom + 6}px`;
    shell.moreMenu.style.right = `${Math.max(8, window.innerWidth - rect.right)}px`;
    shell.moreBtn.setAttribute('aria-expanded', 'true');
    moreMenuOpen = true;
    const first = shell.moreMenu.querySelector<HTMLButtonElement>('.dropdown-item');
    first?.focus();
  }

  function toggleMoreMenu(): void {
    if (moreMenuOpen) closeMoreMenu();
    else openMoreMenu();
  }

  // ---------------------------------------------------------- theme & prefs

  function applyTheme(theme: ThemeName, refresh = true): void {
    currentTheme = theme;
    applyRootAppearance(theme);
    modals.syncSettingsUI();
    editor.applyTheme(theme);
    previewCss = '';
    if (!refresh) return;
    if (isPreviewVisible()) void refreshPreview();
    else previewStale = true;
  }

  function applyWrap(on: boolean): void {
    wrap = on;
    editor.applyWrap(on);
    modals.syncSettingsUI();
  }

  function applyMath(on: boolean): void {
    math = on;
    modals.syncSettingsUI();
    if (isPreviewVisible()) void refreshPreview();
    else previewStale = true;
  }

  async function toggleTheme(): Promise<void> {
    const next: ThemeName = currentTheme === 'dark' ? 'light' : 'dark';
    try {
      await host.setTheme(next);
      applyTheme(next);
    } catch (err) {
      console.error('SetTheme failed', err);
    }
  }

  async function toggleWrap(): Promise<void> {
    const next = !wrap;
    try {
      await host.setWrap(next);
      applyWrap(next);
    } catch (err) {
      console.error('SetWrap failed', err);
    }
  }

  async function toggleMath(): Promise<void> {
    const next = !math;
    try {
      await host.setMath(next);
      applyMath(next);
    } catch (err) {
      console.error('SetMath failed', err);
    }
  }

  // ------------------------------------------------------------- rendering

  async function refreshPreview(): Promise<void> {
    const md = editor.getDoc();
    const version = ++renderVersion;
    try {
      const [html, css] = await Promise.all([host.render(md), cssForTheme()]);
      if (version !== renderVersion) return;
      previewCss = css;
      preview.write(html, css, math);
      tocView.update(md);
      previewStale = false;
      if (shell.status.classList.contains('error')) return;
      reportStatus(dirty ? '未保存' : '就绪', dirty ? 'unsaved' : 'ok');
    } catch (err) {
      console.error('render failed', err);
      reportStatus('渲染失败', 'error');
    }
  }

  // -------------------------------------------------------------- file ops

  function setTitle(name: string): void {
    shell.title.textContent = name;
    void host.setTitle(`Mado — ${name}`);
  }

  async function loadContent(path: string, content: string): Promise<void> {
    renderScheduler.cancel();
    currentFile = path;
    tocView.reset();
    editor.replaceDoc(content);
    setDirty(false);
    setTitle(baseName(path));
    reportStatus('就绪', 'ok');
    if (isPreviewVisible()) {
      await refreshPreview();
      return;
    }
    previewStale = true;
    preview.setEmpty(content.trim().length === 0);
    tocView.update(content);
  }

  async function openPath(path: string): Promise<void> {
    try {
      if (!(await confirmDiscard())) return;
      const content = await host.loadFile(path);
      await loadContent(path, content);
    } catch (err) {
      console.error(err);
      reportStatus('打开失败', 'error');
    }
  }

  async function openFile(): Promise<void> {
    try {
      const path = await host.openFileDialog();
      if (!path) return;
      await openPath(path);
    } catch (err) {
      console.error(err);
      reportStatus('打开失败', 'error');
    }
  }

  async function saveCurrent(): Promise<boolean> {
    let path = currentFile;
    if (!path) {
      path = await host.saveFileDialog();
      if (!path) return false;
    }
    try {
      await host.saveFile(path, editor.getDoc());
      currentFile = path;
      setTitle(baseName(path));
      setDirty(false);
      reportStatus('已保存', 'ok');
      return true;
    } catch (err) {
      console.error(err);
      reportStatus('保存失败', 'error');
      return false;
    }
  }

  async function newFile(): Promise<void> {
    if (!(await confirmDiscard())) return;
    renderScheduler.cancel();
    currentFile = '';
    tocView.reset();
    editor.replaceDoc('');
    setDirty(false);
    setTitle('未命名');
    reportStatus('就绪', 'ok');
    if (isPreviewVisible()) {
      await refreshPreview();
      return;
    }
    previewStale = true;
    previewCss = '';
    preview.setEmpty(true);
  }

  async function confirmDiscard(): Promise<boolean> {
    if (!dirty) return true;
    const choice = await modals.askUnsaved();
    if (choice === 'no') return true;
    if (choice === 'cancel') return false;
    return saveCurrent();
  }

  // ------------------------------------------------------------ close flow

  async function handleCloseFlow(): Promise<void> {
    if (closePending) return;
    closePending = true;
    try {
      const choice = await modals.askUnsaved();
      if (choice === 'cancel') return;
      if (choice === 'yes') {
        const saved = await saveCurrent();
        if (!saved) return;
      }
      await flushWindowState();
      void host.forceQuit();
    } finally {
      closePending = false;
    }
  }

  async function requestClose(): Promise<void> {
    if (!dirty) {
      await flushWindowState();
      void host.forceQuit();
      return;
    }
    await handleCloseFlow();
  }

  async function flushWindowState(): Promise<void> {
    if (windowStateTimer !== null) {
      window.clearTimeout(windowStateTimer);
      windowStateTimer = null;
    }
    try {
      if (await host.isMaximized()) {
        await host.setWindowState(0, 0, true);
        return;
      }
      let w = lastNormalWidth;
      let h = lastNormalHeight;
      if (window.innerWidth >= MIN_WINDOW_WIDTH && window.innerHeight >= MIN_WINDOW_HEIGHT) {
        w = window.innerWidth;
        h = window.innerHeight;
      }
      lastNormalWidth = w;
      lastNormalHeight = h;
      await host.setWindowState(w, h, false);
    } catch (err) {
      console.error('flushWindowState failed', err);
    }
  }

  // --------------------------------------------------------- window chrome

  async function syncMaximisedState(): Promise<void> {
    try {
      const isMax = await host.isMaximized();
      shell.app.classList.toggle('maximised', isMax);
      shell.winMax.innerHTML = isMax ? ICON_RESTORE : ICON_MAXIMIZE;
    } catch {
      // Host runtime not ready.
    }
  }

  async function toggleMaximize(): Promise<void> {
    const wasMax = await host.isMaximized();
    if (wasMax) await host.unmaximize();
    else await host.maximize();
    window.setTimeout(() => { void syncMaximisedState(); }, 60);
  }

  function setMode(mode: PaneMode): void {
    if (isPreviewVisible()) preview.captureScrollBeforeHide();
    activeMode = mode;
    shell.pane.classList.remove('editor-only', 'preview-only');
    if (mode === 'editor') shell.pane.classList.add('editor-only');
    if (mode === 'preview') shell.pane.classList.add('preview-only');
    for (const key of MODE_ORDER) {
      const btn = shell.modeButtons[key];
      const active = key === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    }
    positionModeThumb(mode, true);
    if (isPreviewVisible()) preview.restoreScrollAfterShow();
    preview.syncGutter(isPreviewVisible());
    if (isPreviewVisible() && previewStale) {
      renderScheduler.cancel();
      void refreshPreview();
    }
    if (mode !== 'preview') editor.syncMeasure();
    tocView.renderIfDirty();
  }

  // ---------------------------------------------------------------- wiring

  window.addEventListener('keydown', handleGlobalKeydown, { capture: true });

  shell.paletteBtn.addEventListener('click', () => palette.open());
  shell.saveBtn.addEventListener('click', () => { void saveCurrent(); });
  shell.moreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleMoreMenu();
  });

  document.addEventListener('pointerdown', (e) => {
    if (!moreMenuOpen) return;
    const target = e.target as Node | null;
    if (target && (shell.moreMenu.contains(target) || shell.moreBtn.contains(target))) return;
    closeMoreMenu();
  });

  shell.moreMenu.addEventListener('keydown', (e) => {
    const items = [...shell.moreMenu.querySelectorAll<HTMLButtonElement>('.dropdown-item')];
    if (items.length === 0) return;
    const idx = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(idx + 1) % items.length].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(idx - 1 + items.length) % items.length].focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0].focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1].focus();
    }
  });

  for (const mode of MODE_ORDER) {
    shell.modeButtons[mode].addEventListener('click', () => setMode(mode));
  }

  shell.winMin.addEventListener('click', () => { void host.minimize(); });
  shell.winMax.addEventListener('click', () => { void toggleMaximize(); });
  shell.winClose.addEventListener('click', () => { void requestClose(); });

  // Drag-and-drop overlay feedback while dragging files over the window.
  const hasFiles = (e: DragEvent): boolean => Boolean(e.dataTransfer?.types?.includes('Files'));
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    shell.dropOverlay.hidden = false;
  });
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
  });
  window.addEventListener('dragleave', (e) => {
    if (dragDepth > 0 && e.relatedTarget === null) {
      dragDepth = 0;
      shell.dropOverlay.hidden = true;
      return;
    }
    if (!hasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) shell.dropOverlay.hidden = true;
  });
  window.addEventListener('drop', () => {
    dragDepth = 0;
    shell.dropOverlay.hidden = true;
  });

  host.onWindowActive((active) => {
    document.documentElement.dataset.windowActive = String(active);
  });

  window.addEventListener('resize', () => {
    positionModeThumb(activeMode, false);
    if (moreMenuOpen) closeMoreMenu();

    if (resizeSyncTimer !== null) window.clearTimeout(resizeSyncTimer);
    resizeSyncTimer = window.setTimeout(() => {
      resizeSyncTimer = null;
      void syncMaximisedState();
    }, 100);

    if (windowStateTimer !== null) window.clearTimeout(windowStateTimer);
    windowStateTimer = window.setTimeout(() => {
      windowStateTimer = null;
      void flushWindowState();
    }, 250);
  });

  host.onFileDrop((paths) => {
    dragDepth = 0;
    shell.dropOverlay.hidden = true;
    const path = paths.find((candidate) => /\.(md|markdown|mdown|txt)$/i.test(candidate));
    if (path) void openPath(path);
  });

  host.onOpenFile((path) => { void openPath(path); });
  host.onRequestClose(() => { void handleCloseFlow(); });

  await pageLoaded;
  positionModeThumb(activeMode, false);
  void host.showWindow();
  try {
    const path = await startupFilePromise;
    if (path) {
      const content = await host.loadFile(path);
      await loadContent(path, content);
    } else {
      await newFile();
    }
  } catch (err) {
    console.error('init: open failed', err);
    await newFile();
    reportStatus('打开失败', 'error');
  }
  updateMetrics(editor.getMetrics());
  editor.focus();
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', () => { void init(); }, { once: true });
} else {
  void init();
}
