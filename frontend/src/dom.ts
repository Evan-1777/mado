/* Declarative construction of the mono v0.4.0 / Linear shell.
   One module owns the DOM skeleton and accessibility contract so coordinators
   receive typed element references without querying the document themselves. */

import {
  ICON_COLLAPSE_ALL,
  ICON_DRAWER_OPEN,
  ICON_MAXIMIZE,
  ICON_MINIMIZE,
  ICON_MORE,
  ICON_SAVE,
  ICON_SEARCH,
  ICON_UPLOAD,
  ICON_WIN_CLOSE,
} from './icons';

/** A single-viewport application shows one document at a time. */
export type PaneMode = 'editor' | 'preview' | 'split';

export interface AppShell {
  app: HTMLElement;
  title: HTMLElement;
  dirtyDot: HTMLElement;
  status: HTMLElement;
  statusText: HTMLElement;
  metricCursor: HTMLElement;
  metricWords: HTMLElement;
  metricLines: HTMLElement;
  tocCollapse: HTMLButtonElement;
  modeSeg: HTMLElement;
  modeThumb: HTMLElement;
  modeButtons: Record<PaneMode, HTMLButtonElement>;
  paletteBtn: HTMLButtonElement;
  saveBtn: HTMLButtonElement;
  moreBtn: HTMLButtonElement;
  moreMenu: HTMLElement;
  winMin: HTMLButtonElement;
  winMax: HTMLButtonElement;
  winClose: HTMLButtonElement;
  pane: HTMLElement;
  dropOverlay: HTMLElement;
  tocSidebar: HTMLElement;
  tocToggleAll: HTMLButtonElement;
  tocTree: HTMLElement;
  tocEmpty: HTMLElement;
  tocSplitter: HTMLElement;
  editorCol: HTMLElement;
  editorHost: HTMLElement;
  previewCol: HTMLElement;
  previewIframe: HTMLIFrameElement;
  previewEmpty: HTMLElement;
}

/** Builds the shell inside `root` and returns its typed references. */
export function mountAppShell(root: HTMLElement): AppShell {
  root.innerHTML = `
    <header class="top-app-bar">
      <div class="app-bar-leading">
        <button class="ui-icon-btn" id="toc-collapse" type="button" title="目录" aria-label="展开目录" aria-expanded="false" aria-controls="toc-sidebar">${ICON_DRAWER_OPEN}</button>
        <div class="title-group">
          <span id="title">Mado</span>
          <span class="dirty-dot" id="dirty-dot" hidden aria-label="有未保存修改" title="未保存"></span>
        </div>
      </div>
      <div class="app-bar-center">
        <div class="seg" id="mode-seg" role="tablist" aria-label="视图模式">
          <span class="seg-thumb" id="mode-thumb" aria-hidden="true"></span>
          <button class="active" id="tab-editor" type="button" data-mode="editor" role="tab" aria-selected="true" aria-controls="editor-col">编辑</button>
          <button id="tab-preview" type="button" data-mode="preview" role="tab" aria-selected="false" aria-controls="preview-col">预览</button>
          <button id="tab-split" type="button" data-mode="split" role="tab" aria-selected="false" aria-controls="editor-col preview-col">分栏</button>
        </div>
      </div>
      <div class="app-bar-trailing">
        <button class="palette-trigger" id="btn-palette" type="button" title="命令面板 (Ctrl+K)" aria-label="打开命令面板">
          ${ICON_SEARCH}
          <span class="palette-trigger-label">命令</span>
          <kbd class="palette-trigger-kbd">Ctrl K</kbd>
        </button>
        <button class="ui-icon-btn save-btn" id="btn-save" type="button" title="保存 (Ctrl+S)" aria-label="保存">${ICON_SAVE}</button>
        <button class="ui-icon-btn" id="btn-more" type="button" title="更多操作" aria-label="更多操作" aria-haspopup="menu" aria-expanded="false" aria-controls="more-menu">${ICON_MORE}</button>
        <span class="app-bar-divider" aria-hidden="true"></span>
        <div class="win-controls">
          <button class="win-btn win-min" type="button" title="最小化" aria-label="最小化">${ICON_MINIMIZE}</button>
          <button class="win-btn win-max" type="button" title="最大化" aria-label="最大化">${ICON_MAXIMIZE}</button>
          <button class="win-btn win-close" type="button" title="关闭" aria-label="关闭">${ICON_WIN_CLOSE}</button>
        </div>
      </div>
    </header>

    <div class="dropdown-menu" id="more-menu" role="menu" aria-label="更多操作" hidden></div>

    <main class="pane editor-only" id="pane">
      <aside class="toc-sidebar collapsed" id="toc-sidebar" aria-label="文档目录">
        <div class="toc-header">
          <span class="toc-title">目录</span>
          <button class="ui-icon-btn toc-toggle-all-btn" id="toc-toggle-all" type="button" title="全部收起" aria-label="全部收起">${ICON_COLLAPSE_ALL}</button>
        </div>
        <nav class="toc-tree" id="toc-tree"></nav>
        <div class="toc-empty" id="toc-empty">暂无标题</div>
      </aside>
      <div class="toc-splitter" id="toc-splitter" role="separator" aria-label="调整目录宽度" aria-orientation="vertical" aria-valuemin="160" aria-valuemax="420" aria-valuenow="240" aria-valuetext="240 像素" tabindex="0"></div>
      <section class="editor-col" id="editor-col" role="tabpanel" aria-labelledby="tab-editor">
        <div class="editor-wrap" id="editor-host"></div>
      </section>
      <section class="preview-col" id="preview-col" role="tabpanel" aria-labelledby="tab-preview">
        <iframe class="preview-frame" id="preview" sandbox="allow-same-origin" title="预览"></iframe>
        <div class="placeholder" id="preview-empty" hidden>暂无预览内容</div>
      </section>
      <div class="drop-overlay" id="drop-overlay" hidden aria-hidden="true">
        <div class="drop-overlay-card">
          ${ICON_UPLOAD}
          <span>释放打开 Markdown 文件</span>
        </div>
      </div>
    </main>

    <footer class="status-bar" aria-label="文档状态">
      <div class="status-left">
        <span class="status stealth" id="status"><span class="status-dot" aria-hidden="true"></span><span id="status-text">就绪</span></span>
      </div>
      <div class="status-right">
        <span class="metric" id="metric-cursor">Ln 1, Col 1</span>
        <span class="metric-sep" aria-hidden="true">·</span>
        <span class="metric" id="metric-words">0 字</span>
        <span class="metric-sep" aria-hidden="true">·</span>
        <span class="metric" id="metric-lines">1 行</span>
      </div>
    </footer>
  `;

  const pick = <T extends Element>(selector: string): T => {
    const el = root.querySelector<T>(selector);
    if (!el) throw new Error(`shell element missing: ${selector}`);
    return el;
  };
  const byId = <T extends Element>(id: string): T => pick<T>(`#${id}`);

  return {
    app: root,
    title: byId<HTMLElement>('title'),
    dirtyDot: byId<HTMLElement>('dirty-dot'),
    status: byId<HTMLElement>('status'),
    statusText: byId<HTMLElement>('status-text'),
    metricCursor: byId<HTMLElement>('metric-cursor'),
    metricWords: byId<HTMLElement>('metric-words'),
    metricLines: byId<HTMLElement>('metric-lines'),
    tocCollapse: byId<HTMLButtonElement>('toc-collapse'),
    modeSeg: byId<HTMLElement>('mode-seg'),
    modeThumb: byId<HTMLElement>('mode-thumb'),
    modeButtons: {
      editor: byId<HTMLButtonElement>('tab-editor'),
      preview: byId<HTMLButtonElement>('tab-preview'),
      split: byId<HTMLButtonElement>('tab-split'),
    },
    paletteBtn: byId<HTMLButtonElement>('btn-palette'),
    saveBtn: byId<HTMLButtonElement>('btn-save'),
    moreBtn: byId<HTMLButtonElement>('btn-more'),
    moreMenu: byId<HTMLElement>('more-menu'),
    winMin: pick<HTMLButtonElement>('.win-min'),
    winMax: pick<HTMLButtonElement>('.win-max'),
    winClose: pick<HTMLButtonElement>('.win-close'),
    pane: byId<HTMLElement>('pane'),
    dropOverlay: byId<HTMLElement>('drop-overlay'),
    tocSidebar: byId<HTMLElement>('toc-sidebar'),
    tocToggleAll: byId<HTMLButtonElement>('toc-toggle-all'),
    tocTree: byId<HTMLElement>('toc-tree'),
    tocEmpty: byId<HTMLElement>('toc-empty'),
    tocSplitter: byId<HTMLElement>('toc-splitter'),
    editorCol: byId<HTMLElement>('editor-col'),
    editorHost: byId<HTMLElement>('editor-host'),
    previewCol: byId<HTMLElement>('preview-col'),
    previewIframe: byId<HTMLIFrameElement>('preview'),
    previewEmpty: byId<HTMLElement>('preview-empty'),
  };
}
