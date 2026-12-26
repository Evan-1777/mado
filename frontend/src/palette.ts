/* Command palette (Ctrl+K): Linear-style quick switcher aggregating document
   actions, view modes, preferences and heading jumps inside a native <dialog>
   so it stacks above the sandboxed preview iframe with full focus trapping. */

import { ICON_HEADING } from './icons';
import { matchScore } from './textUtils';
import type { TocNode } from './toc';

export { matchScore };

export interface PaletteItem {
  id: string;
  group: '命令' | '标题';
  label: string;
  shortcut?: string;
  icon?: string;
  meta?: string;
  keywords?: string;
  run(): void;
}

export interface CommandPalette {
  open(): void;
  close(): void;
  isOpen(): boolean;
}

export interface CommandPaletteDeps {
  getCommands(): PaletteItem[];
  getHeadings(): TocNode[];
  onJumpHeading(node: TocNode): void;
}

export function createCommandPalette(deps: CommandPaletteDeps): CommandPalette {
  const dialog = document.getElementById('palette-dialog') as HTMLDialogElement | null;
  const input = document.getElementById('palette-input') as HTMLInputElement | null;
  const listEl = document.getElementById('palette-list') as HTMLElement | null;
  const emptyEl = document.getElementById('palette-empty') as HTMLElement | null;

  let filtered: PaletteItem[] = [];
  let activeIndex = 0;
  let lastTrigger: HTMLElement | null = null;

  function collectItems(): PaletteItem[] {
    const commands = deps.getCommands();
    const headings = deps.getHeadings().map<PaletteItem>((node) => ({
      id: `heading-${node.line}-${node.id}`,
      group: '标题',
      label: node.text,
      meta: `H${node.level} · L${node.line + 1}`,
      icon: ICON_HEADING,
      keywords: `h${node.level} heading 标题`,
      run: () => deps.onJumpHeading(node),
    }));
    return [...commands, ...headings];
  }

  function updateActiveRow(): void {
    if (!listEl) return;
    const rows = listEl.querySelectorAll<HTMLElement>('.palette-item');
    rows.forEach((row, idx) => {
      const selected = idx === activeIndex;
      row.classList.toggle('active', selected);
      row.setAttribute('aria-selected', String(selected));
      if (selected) row.scrollIntoView({ block: 'nearest' });
    });
  }

  function renderList(query: string): void {
    if (!listEl || !emptyEl) return;
    const scored = collectItems()
      .map((item) => ({ item, score: matchScore(query, item) }))
      .filter((entry) => entry.score > 0);
    scored.sort((a, b) => {
      if (a.item.group !== b.item.group && !query.trim()) {
        return a.item.group === '命令' ? -1 : 1;
      }
      return b.score - a.score;
    });
    filtered = scored.map((entry) => entry.item);
    activeIndex = 0;

    listEl.innerHTML = '';
    emptyEl.hidden = filtered.length > 0;
    if (filtered.length === 0) return;

    const frag = document.createDocumentFragment();
    let currentGroup = '';
    filtered.forEach((item, idx) => {
      if (!query.trim() && item.group !== currentGroup) {
        currentGroup = item.group;
        const header = document.createElement('div');
        header.className = 'palette-group';
        header.setAttribute('role', 'presentation');
        header.textContent = currentGroup;
        frag.appendChild(header);
      }

      const row = document.createElement('button');
      row.type = 'button';
      row.className = idx === 0 ? 'palette-item active' : 'palette-item';
      row.dataset.index = String(idx);
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(idx === 0));

      const iconWrap = document.createElement('span');
      iconWrap.className = 'palette-item-icon';
      iconWrap.innerHTML = item.icon ?? '';

      const label = document.createElement('span');
      label.className = 'palette-item-label';
      label.textContent = item.label;

      row.append(iconWrap, label);

      if (item.meta) {
        const meta = document.createElement('span');
        meta.className = 'palette-item-meta';
        meta.textContent = item.meta;
        row.appendChild(meta);
      }

      if (item.shortcut) {
        const kbd = document.createElement('kbd');
        kbd.className = 'palette-kbd';
        kbd.textContent = item.shortcut;
        row.appendChild(kbd);
      }

      frag.appendChild(row);
    });
    listEl.appendChild(frag);
  }

  function runAt(idx: number): void {
    const item = filtered[idx];
    if (!item) return;
    close();
    item.run();
  }

  function open(): void {
    if (!dialog || dialog.open) return;
    lastTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (input) input.value = '';
    renderList('');
    dialog.showModal();
    input?.focus();
  }

  function close(): void {
    if (!dialog?.open) return;
    dialog.close();
  }

  dialog?.addEventListener('close', () => {
    lastTrigger?.focus();
    lastTrigger = null;
  });

  dialog?.addEventListener('click', (e) => {
    if (e.target === dialog) {
      const rect = dialog.getBoundingClientRect();
      const inside = e.clientY >= rect.top && e.clientY <= rect.bottom && e.clientX >= rect.left && e.clientX <= rect.right;
      if (!inside) close();
    }
  });

  input?.addEventListener('input', () => {
    renderList(input.value);
  });

  input?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filtered.length === 0) return;
      activeIndex = (activeIndex + 1) % filtered.length;
      updateActiveRow();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filtered.length === 0) return;
      activeIndex = (activeIndex - 1 + filtered.length) % filtered.length;
      updateActiveRow();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runAt(activeIndex);
    }
  });

  listEl?.addEventListener('click', (e) => {
    const row = (e.target as HTMLElement | null)?.closest<HTMLElement>('.palette-item');
    if (!row) return;
    const idx = Number.parseInt(row.dataset.index ?? '-1', 10);
    if (idx >= 0) runAt(idx);
  });

  listEl?.addEventListener('pointermove', (e) => {
    const row = (e.target as HTMLElement | null)?.closest<HTMLElement>('.palette-item');
    if (!row) return;
    const idx = Number.parseInt(row.dataset.index ?? '-1', 10);
    if (idx >= 0 && idx !== activeIndex) {
      activeIndex = idx;
      updateActiveRow();
    }
  });

  return {
    open,
    close,
    isOpen: () => Boolean(dialog?.open),
  };
}
