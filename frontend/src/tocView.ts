/* Outline drawer view: renders the parsed heading tree, keeps the expansion
   state across edits, and owns the drawer's width (drag + keyboard). */

import type { AppShell } from './dom';
import {
  ICON_CHEVRON_RIGHT,
  ICON_COLLAPSE_ALL,
  ICON_DRAWER_CLOSE,
  ICON_DRAWER_OPEN,
  ICON_EXPAND_ALL,
  ICON_EXPAND_MORE,
} from './icons';
import { flattenToc, parseToc, restoreTocExpansion, type TocNode } from './toc';

export interface TocView {
  /** Re-parses the document; redraws only when the outline structure changed. */
  update(markdownText: string): void;
  /** Draws the outline a hidden drawer deferred. */
  renderIfDirty(): void;
  /** Returns flat headings list (flushing deferred markdown if needed). */
  getHeadings(): TocNode[];
  /** Resets the tree, for a new or freshly opened document. */
  reset(): void;
  isDrawerVisible(): boolean;
}

export function createTocView(shell: AppShell, onJump: (node: TocNode) => void): TocView {
  const { tocSidebar, tocTree, tocEmpty, tocCollapse, tocSplitter, tocToggleAll } = shell;

  let widthBounds: { min: number; max: number } | null = null;
  let roots: TocNode[] = [];
  let nodeById = new Map<number, TocNode>();
  let lastSignature = '';
  let pendingMarkdown: string | null = null;
  let dirty = false;
  let width: number | null = null;

  function ensureWidthBounds(): { min: number; max: number } {
    if (!widthBounds) {
      const style = getComputedStyle(document.documentElement);
      const readPx = (name: string, fallback: number) => Number.parseInt(style.getPropertyValue(name), 10) || fallback;
      widthBounds = {
        min: readPx('--toc-w-min', 160),
        max: readPx('--toc-w-max', 420),
      };
      width = readPx('--toc-w', 240);
    }
    return widthBounds;
  }

  function isDrawerVisible(): boolean {
    return !tocSidebar.classList.contains('collapsed');
  }

  function setWidth(next: number): void {
    const bounds = ensureWidthBounds();
    width = Math.min(bounds.max, Math.max(bounds.min, next));
    tocSidebar.style.flexBasis = `${width}px`;
    tocSplitter.setAttribute('aria-valuenow', String(width));
    tocSplitter.setAttribute('aria-valuetext', `${width} 像素`);
  }

  function updateToggleAll(all: TocNode[]): void {
    const hasParents = all.some((n) => n.children.length > 0);
    if (!hasParents) {
      tocToggleAll.disabled = true;
      tocToggleAll.innerHTML = ICON_COLLAPSE_ALL;
      tocToggleAll.title = '全部收起';
      tocToggleAll.setAttribute('aria-label', '全部收起');
      return;
    }
    tocToggleAll.disabled = false;
    const expanded = all.some((n) => n.children.length > 0 && n.expanded);
    const label = expanded ? '全部收起' : '全部展开';
    tocToggleAll.innerHTML = expanded ? ICON_COLLAPSE_ALL : ICON_EXPAND_ALL;
    tocToggleAll.title = label;
    tocToggleAll.setAttribute('aria-label', label);
  }

  function renderNode(node: TocNode, frag: DocumentFragment): void {
    const row = document.createElement('div');
    row.className = `toc-row toc-level-${node.level}`;
    row.dataset.id = String(node.id);

    if (node.children.length > 0) {
      const toggle = document.createElement('button');
      toggle.className = 'toc-toggle';
      toggle.type = 'button';
      toggle.innerHTML = node.expanded ? ICON_EXPAND_MORE : ICON_CHEVRON_RIGHT;
      toggle.title = node.expanded ? '折叠' : '展开';
      toggle.setAttribute('aria-label', node.expanded ? '折叠子目录' : '展开子目录');
      row.appendChild(toggle);
    } else {
      const spacer = document.createElement('span');
      spacer.className = 'toc-toggle-spacer';
      row.appendChild(spacer);
    }

    const link = document.createElement('span');
    link.className = 'toc-link';
    link.textContent = node.text;
    link.title = node.text;

    const badge = document.createElement('span');
    badge.className = 'toc-badge';
    badge.textContent = `H${node.level}`;

    row.append(link, badge);
    frag.appendChild(row);

    if (node.children.length > 0 && node.expanded) {
      for (const child of node.children) renderNode(child, frag);
    }
  }

  function render(): void {
    dirty = false;
    tocTree.innerHTML = '';
    const all = flattenToc(roots);
    tocEmpty.hidden = all.length > 0;
    updateToggleAll(all);
    if (all.length === 0) return;

    const frag = document.createDocumentFragment();
    for (const root of roots) renderNode(root, frag);
    tocTree.appendChild(frag);
  }

  function applyMarkdown(markdownText: string): boolean {
    const next = parseToc(markdownText);
    const all = flattenToc(next);
    const signature = all.map((it) => `${it.level}:${it.line}:${it.text}`).join('\x01');
    if (signature === lastSignature) return false;
    lastSignature = signature;
    restoreTocExpansion(roots, next);
    roots = next;
    nodeById = new Map(all.map((n) => [n.id, n]));
    return true;
  }

  function flushPending(): void {
    if (!dirty) return;
    if (pendingMarkdown !== null) {
      const md = pendingMarkdown;
      pendingMarkdown = null;
      const changed = applyMarkdown(md);
      dirty = false;
      if (!changed) return;
    }
    render();
  }

  tocTree.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    const row = target?.closest<HTMLElement>('.toc-row');
    if (!row) return;
    const node = nodeById.get(Number.parseInt(row.dataset.id ?? '-1', 10));
    if (!node) return;
    if (target?.closest('.toc-toggle')) {
      node.expanded = !node.expanded;
      render();
      return;
    }
    onJump(node);
  });

  tocToggleAll.addEventListener('click', () => {
    const parents = flattenToc(roots).filter((n) => n.children.length > 0);
    if (parents.length === 0) return;
    const targetState = !parents.some((n) => n.expanded);
    for (const node of parents) node.expanded = targetState;
    render();
  });

  tocCollapse.addEventListener('click', () => {
    tocSidebar.classList.toggle('collapsed');
    const collapsed = !isDrawerVisible();
    tocCollapse.innerHTML = collapsed ? ICON_DRAWER_OPEN : ICON_DRAWER_CLOSE;
    const label = collapsed ? '展开目录' : '折叠目录';
    tocCollapse.title = label;
    tocCollapse.setAttribute('aria-label', label);
    tocCollapse.setAttribute('aria-expanded', String(!collapsed));
    if (!collapsed) flushPending();
  });

  tocSplitter.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !isDrawerVisible()) return;
    event.preventDefault();
    tocSplitter.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = tocSidebar.getBoundingClientRect().width;
    const move = (e: PointerEvent) => setWidth(startWidth + e.clientX - startX);
    const end = () => {
      tocSplitter.removeEventListener('pointermove', move);
      tocSplitter.removeEventListener('pointerup', end);
      tocSplitter.removeEventListener('pointercancel', end);
    };
    tocSplitter.addEventListener('pointermove', move);
    tocSplitter.addEventListener('pointerup', end);
    tocSplitter.addEventListener('pointercancel', end);
  });

  tocSplitter.addEventListener('keydown', (event) => {
    const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!direction) return;
    event.preventDefault();
    ensureWidthBounds();
    setWidth((width ?? 240) + direction * 16);
  });

  tocCollapse.innerHTML = ICON_DRAWER_OPEN;

  return {
    update: (markdownText) => {
      if (!isDrawerVisible()) {
        pendingMarkdown = markdownText;
        dirty = true;
        return;
      }
      pendingMarkdown = null;
      if (applyMarkdown(markdownText)) render();
    },
    renderIfDirty: flushPending,
    getHeadings: () => {
      if (pendingMarkdown !== null) {
        const md = pendingMarkdown;
        pendingMarkdown = null;
        if (applyMarkdown(md)) dirty = true;
      }
      return flattenToc(roots);
    },
    reset: () => {
      lastSignature = '';
      roots = [];
      nodeById = new Map();
      pendingMarkdown = null;
      dirty = false;
      render();
    },
    isDrawerVisible,
  };
}
