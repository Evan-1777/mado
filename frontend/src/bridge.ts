/* The single seam between the app modules and the desktop host.
   Business modules never import the generated client or test for the host
   themselves: they call `host`. Running the same bundle in a plain or
   headless browser (the smoke scripts) takes the in-memory fallback, so a
   missing `window.mygo` can never abort initialisation. */

import { isMyGo, currentWindow, onFileDrop, windowActive, onWindowActive } from 'mygo-runtime';
import { App, events, type Settings } from './mygo';

export type { Settings };

/** Result of a host event subscription. */
export type Unsubscribe = () => void;

/** Everything the app needs from the desktop host. */
export interface Host {
  loadFile(path: string): Promise<string>;
  saveFile(path: string, content: string): Promise<void>;
  render(md: string): Promise<string>;
  getCSS(): Promise<string>;
  getThemeCSS(themeName: string): Promise<string>;
  getSettings(): Promise<Settings>;
  setTheme(themeName: string): Promise<void>;
  setWrap(wrap: boolean): Promise<void>;
  setMath(math: boolean): Promise<void>;
  setPreviewFont(font: string): Promise<void>;
  setWindowState(width: number, height: number, maximized: boolean): Promise<void>;
  showWindow(): Promise<void>;
  setClipboard(text: string): Promise<void>;
  getStartupFile(): Promise<string>;
  setDirty(dirty: boolean): Promise<void>;
  forceQuit(): Promise<void>;
  openFileDialog(): Promise<string>;
  saveFileDialog(): Promise<string>;
  saveHtmlFileDialog(defaultFilename: string): Promise<string>;
  saveHtmlFile(path: string, content: string): Promise<void>;
  minimize(): Promise<void>;
  maximize(): Promise<void>;
  unmaximize(): Promise<void>;
  isMaximized(): Promise<boolean>;
  setTitle(title: string): Promise<void>;
  windowActive(): boolean;
  onWindowActive(listener: (active: boolean) => void): Unsubscribe;
  onFileDrop(listener: (paths: string[]) => void): Unsubscribe;
  onRequestClose(listener: () => void): Unsubscribe;
  onOpenFile(listener: (path: string) => void): Unsubscribe;
}

const NOOP = () => {};
const noopAsync = () => Promise.resolve();
const emptyAsync = () => Promise.resolve('');

const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  wrap: true,
  math: true,
  previewFont: 'Cascadia Code',
  windowWidth: 1280,
  windowHeight: 800,
  windowMaximized: false,
};

// Keep in sync with settings.DefaultPreviewFont (Go side).
export const DEFAULT_PREVIEW_FONT = 'Cascadia Code';

/** Minimal Markdown-to-HTML fallback for a browser without the Go renderer. */
function fallbackRender(md: string): string {
  const escaped = md
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  if (escaped.trim() === '') return '';
  return escaped
    .split(/\n{2,}/)
    .map((block) => `<p>${block.replace(/\n/g, '<br/>')}</p>`)
    .join('\n');
}

const desktopHost: Host = {
  ...App,
  minimize: () => currentWindow.minimize(),
  maximize: () => currentWindow.maximize(),
  unmaximize: () => currentWindow.unmaximize(),
  isMaximized: () => currentWindow.isMaximized(),
  setTitle: (title) => currentWindow.setTitle(title),
  windowActive: () => windowActive(),
  onWindowActive: (listener) => onWindowActive(listener),
  onFileDrop: (listener) => onFileDrop((drop) => listener(drop.paths)),
  onRequestClose: (listener) => events.requestClose.on(listener),
  onOpenFile: (listener) => events.openFile.on(listener),
};

const browserHost: Host = {
  loadFile: emptyAsync,
  saveFile: noopAsync,
  render: (md) => Promise.resolve(fallbackRender(md)),
  getCSS: emptyAsync,
  getThemeCSS: emptyAsync,
  getSettings: () => Promise.resolve(DEFAULT_SETTINGS),
  setTheme: noopAsync,
  setWrap: noopAsync,
  setMath: noopAsync,
  setPreviewFont: noopAsync,
  setWindowState: noopAsync,
  showWindow: noopAsync,
  setClipboard: (text) => navigator.clipboard?.writeText(text).catch(NOOP) ?? Promise.resolve(),
  getStartupFile: emptyAsync,
  setDirty: noopAsync,
  forceQuit: noopAsync,
  openFileDialog: emptyAsync,
  saveFileDialog: emptyAsync,
  saveHtmlFileDialog: emptyAsync,
  saveHtmlFile: noopAsync,
  minimize: noopAsync,
  maximize: noopAsync,
  unmaximize: noopAsync,
  isMaximized: () => Promise.resolve(false),
  setTitle: (title) => {
    document.title = title;
    return Promise.resolve();
  },
  windowActive: () => document.hasFocus(),
  onWindowActive: (listener) => {
    const onFocus = () => listener(true);
    const onBlur = () => listener(false);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
    };
  },
  onFileDrop: () => NOOP,
  onRequestClose: () => NOOP,
  onOpenFile: () => NOOP,
};

/** The desktop host inside MyGo, the in-memory fallback elsewhere. */
export const host: Host = isMyGo() ? desktopHost : browserHost;
