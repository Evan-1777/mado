/* The three top-level dialogs: unsaved-changes confirm, preferences and
   standalone HTML export. Uses native <dialog> for top-layer stacking over the
   preview iframe, Esc dismissal and focus trapping. */

import { host } from './bridge';
import type { ThemeName } from './editor';
import { createFontCommitter } from './fontCommit';
import { exportToHtmlData } from './htmlExporter';
import { renderMathInRoot } from './preview';

export type UnsavedChoice = 'yes' | 'no' | 'cancel';
export type StatusKind = 'ok' | 'unsaved' | 'error';
export type ExportTheme = 'light' | 'current';
export type ExportMargin = 'std' | 'compact' | 'wide';

export function baseName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

export interface ModalDeps {
  getMarkdown(): string;
  getDocumentTitle(): string;
  getExportBaseName(): string;
  getTheme(): ThemeName;
  getWrap(): boolean;
  getMath(): boolean;
  getCurrentThemeCss(): Promise<string>;
  setTheme(theme: ThemeName): Promise<void>;
  setWrap(wrap: boolean): Promise<void>;
  setMath(math: boolean): Promise<void>;
  applyPreviewFont(font: string): void;
  currentPreviewFont(): string;
  reportStatus(text: string, kind: StatusKind): void;
}

export interface Modals {
  askUnsaved(): Promise<UnsavedChoice>;
  openSettings(): void;
  openExport(): void;
  isAnyOpen(): boolean;
  syncSettingsUI(): void;
}

export function createModals(deps: ModalDeps): Modals {
  const closeDialog = document.getElementById('close-dialog') as HTMLDialogElement | null;
  const settingsDialog = document.getElementById('settings-dialog') as HTMLDialogElement | null;
  const exportDialog = document.getElementById('export-dialog') as HTMLDialogElement | null;
  const paletteDialog = document.getElementById('palette-dialog') as HTMLDialogElement | null;
  const themeDarkBtn = document.getElementById('set-theme-dark') as HTMLButtonElement | null;
  const themeLightBtn = document.getElementById('set-theme-light') as HTMLButtonElement | null;
  const wrapInput = document.getElementById('set-wrap') as HTMLInputElement | null;
  const mathInput = document.getElementById('set-math') as HTMLInputElement | null;
  const fontInput = document.getElementById('set-preview-font') as HTMLInputElement | null;
  const fontErr = document.getElementById('set-preview-font-err') as HTMLElement | null;
  const exportForm = exportDialog?.querySelector('form.export-form') as HTMLFormElement | null;
  const exportThemeSeg = document.getElementById('export-theme-seg');
  const exportMarginSeg = document.getElementById('export-margin-seg');
  const exportSubmitBtn = exportForm?.querySelector<HTMLButtonElement>('button[value="export"]') ?? null;

  let exportTheme: ExportTheme = 'light';
  let exportMargin: ExportMargin = 'std';

  function isAnyOpen(): boolean {
    return Boolean(closeDialog?.open || settingsDialog?.open || exportDialog?.open || paletteDialog?.open);
  }

  function clearFontError(): void {
    if (fontInput) fontInput.removeAttribute('aria-invalid');
    if (fontErr) {
      fontErr.hidden = true;
      fontErr.textContent = '';
    }
  }

  function showFontError(msg: string): void {
    if (fontInput) fontInput.setAttribute('aria-invalid', 'true');
    if (fontErr) {
      fontErr.hidden = false;
      fontErr.textContent = msg;
    }
  }

  // ---------------------------------------------------------- unsaved changes

  function askUnsaved(): Promise<UnsavedChoice> {
    if (!closeDialog || closeDialog.open) return Promise.resolve('cancel');
    const form = closeDialog.querySelector('form');
    if (!form) return Promise.resolve('cancel');
    return new Promise((resolve) => {
      let settled = false;
      const finish = (choice: UnsavedChoice) => {
        if (settled) return;
        settled = true;
        form.removeEventListener('submit', onSubmit);
        closeDialog.removeEventListener('cancel', onCancel);
        closeDialog.removeEventListener('close', onClose);
        resolve(choice);
      };
      const onSubmit = (event: SubmitEvent) => {
        const value = event.submitter?.getAttribute('value');
        if (value === 'yes' || value === 'no' || value === 'cancel') finish(value);
      };
      const onCancel = () => finish('cancel');
      const onClose = () => {
        const value = closeDialog.returnValue;
        finish(value === 'yes' || value === 'no' ? value : 'cancel');
      };
      closeDialog.returnValue = '';
      form.addEventListener('submit', onSubmit);
      closeDialog.addEventListener('cancel', onCancel);
      closeDialog.addEventListener('close', onClose);
      closeDialog.showModal();
    });
  }

  // ----------------------------------------------------------------- settings

  function setSegmentedActive(buttons: Iterable<HTMLButtonElement>, active: HTMLButtonElement): void {
    for (const btn of buttons) {
      const selected = btn === active;
      btn.classList.toggle('active', selected);
      btn.setAttribute('aria-pressed', String(selected));
    }
  }

  function closeOnBackdrop(dialog: HTMLDialogElement | null): void {
    dialog?.addEventListener('click', (e) => {
      const rect = dialog.getBoundingClientRect();
      const inside = e.clientY >= rect.top && e.clientY <= rect.bottom && e.clientX >= rect.left && e.clientX <= rect.right;
      if (!inside) dialog.close();
    });
  }

  function syncSettingsUI(): void {
    const theme = deps.getTheme();
    if (themeDarkBtn && themeLightBtn) {
      setSegmentedActive([themeDarkBtn, themeLightBtn], theme === 'dark' ? themeDarkBtn : themeLightBtn);
    }
    if (wrapInput) wrapInput.checked = deps.getWrap();
    if (mathInput) mathInput.checked = deps.getMath();
    if (fontInput) fontInput.value = deps.currentPreviewFont();
    clearFontError();
  }

  const fontCommitter = createFontCommitter({
    save: (value) => host.setPreviewFont(value),
    apply: (value) => {
      clearFontError();
      deps.applyPreviewFont(value);
      if (fontInput) fontInput.value = value;
    },
    fail: (err) => {
      console.error('SetPreviewFont failed', err);
      showFontError('字体名称无效，已恢复为上次有效设置');
      deps.reportStatus('预览字体无效', 'error');
    },
    restore: (value) => {
      if (fontInput) fontInput.value = value;
    },
    valid: () => deps.currentPreviewFont(),
  });

  function commitPreviewFont(raw: string): void {
    if (!fontInput) return;
    fontCommitter.commit(raw);
  }

  function openSettings(): void {
    if (isAnyOpen()) return;
    syncSettingsUI();
    settingsDialog?.showModal();
    settingsDialog?.focus();
  }

  settingsDialog?.addEventListener('close', () => {
    clearFontError();
  });

  closeOnBackdrop(settingsDialog);

  async function selectTheme(theme: ThemeName): Promise<void> {
    if (deps.getTheme() === theme) return;
    try {
      await deps.setTheme(theme);
    } catch (err) {
      console.error('SetTheme failed', err);
    }
  }

  themeDarkBtn?.addEventListener('click', () => { void selectTheme('dark'); });
  themeLightBtn?.addEventListener('click', () => { void selectTheme('light'); });

  wrapInput?.addEventListener('change', async () => {
    const on = wrapInput.checked;
    try {
      await deps.setWrap(on);
    } catch (err) {
      console.error('SetWrap failed', err);
    }
  });

  mathInput?.addEventListener('change', async () => {
    const on = mathInput.checked;
    try {
      await deps.setMath(on);
    } catch (err) {
      console.error('SetMath failed', err);
    }
  });

  fontInput?.addEventListener('input', () => clearFontError());
  fontInput?.addEventListener('change', () => commitPreviewFont(fontInput.value));
  fontInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitPreviewFont(fontInput.value);
    }
  });

  // ------------------------------------------------------------------- export

  function openExport(): void {
    if (!exportDialog || isAnyOpen()) return;
    exportDialog.returnValue = '';
    exportDialog.showModal();
    exportDialog.focus();
  }

  closeOnBackdrop(exportDialog);

  function bindSegmented(seg: HTMLElement | null, attribute: string, onPick: (value: string) => void): void {
    const buttons = seg?.querySelectorAll<HTMLButtonElement>('button');
    if (!buttons) return;
    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        setSegmentedActive(buttons, btn);
        onPick(btn.getAttribute(attribute) ?? '');
      });
    });
  }

  bindSegmented(exportThemeSeg, 'data-theme', (value) => {
    exportTheme = value === 'current' ? 'current' : 'light';
  });
  bindSegmented(exportMarginSeg, 'data-margin', (value) => {
    exportMargin = value === 'compact' || value === 'wide' ? value : 'std';
  });

  async function runExport(): Promise<void> {
    if (exportSubmitBtn) {
      exportSubmitBtn.disabled = true;
      exportSubmitBtn.textContent = '生成中...';
    }
    try {
      const md = deps.getMarkdown();
      const [html, baseThemeCss] = await Promise.all([
        host.render(md),
        exportTheme === 'light' ? host.getThemeCSS('light') : deps.getCurrentThemeCss(),
      ]);
      const rawTitle = deps.getDocumentTitle() || 'untitled';
      const docTitle = rawTitle.replace(/\.md$/i, '') || rawTitle;
      const htmlData = await exportToHtmlData(html, baseThemeCss, {
        title: docTitle,
        margin: exportMargin,
        renderMath: deps.getMath() ? renderMathInRoot : undefined,
      });

      const chosenPath = await host.saveHtmlFileDialog(`${deps.getExportBaseName() || 'untitled'}.html`);
      if (!chosenPath) return;

      await host.saveHtmlFile(chosenPath, htmlData);
      exportDialog?.close();
      deps.reportStatus(`已导出: ${baseName(chosenPath)}`, 'ok');
    } catch (err) {
      console.error('export failed', err);
      deps.reportStatus('导出失败', 'error');
    } finally {
      if (exportSubmitBtn) {
        exportSubmitBtn.disabled = false;
        exportSubmitBtn.textContent = '导出';
      }
    }
  }

  exportForm?.addEventListener('submit', (event) => {
    const value = (event as SubmitEvent).submitter?.getAttribute('value');
    if (value !== 'export') return;
    event.preventDefault();
    void runExport();
  });

  return { askUnsaved, openSettings, openExport, isAnyOpen, syncSettingsUI };
}
