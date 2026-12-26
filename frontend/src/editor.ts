/* CodeMirror 6 editor: owns the editing surface, mono v0.4.0 syntax themes,
   in-document find/replace (@codemirror/search), caret & word metrics. */

import { Compartment, EditorState, Prec } from '@codemirror/state';
import {
  EditorView, keymap, lineNumbers, highlightActiveLine, drawSelection, dropCursor,
  rectangularSelection, crosshairCursor,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdownLanguage, markdownKeymap, pasteURLAsLink } from '@codemirror/lang-markdown';
import {
  LanguageSupport, HighlightStyle, syntaxHighlighting, indentOnInput,
  bracketMatching, codeFolding, foldKeymap, foldService, syntaxTree,
} from '@codemirror/language';
import {
  search, searchKeymap, openSearchPanel, highlightSelectionMatches,
} from '@codemirror/search';
import { tags as t } from '@lezer/highlight';
import { countWords } from './textUtils';

export { countWords };

export type ThemeName = 'dark' | 'light';

export interface EditorMetrics {
  line: number;
  col: number;
  lines: number;
  chars: number;
  words: number;
}

/** What the editor asks from the coordinator; global shortcuts live in main.ts. */
export interface EditorActions {
  jumpToPreview(line: number): void;
  onChange(): void;
  onMetrics?(metrics: EditorMetrics): void;
}

export interface EditorOptions {
  theme: ThemeName;
  wrap: boolean;
}

export interface Editor {
  getDoc(): string;
  getMetrics(): EditorMetrics;
  replaceDoc(content: string): void;
  applyTheme(theme: ThemeName): void;
  applyWrap(wrap: boolean): void;
  scrollToLine(line: number): void;
  jumpAndFocusLine(line: number): void;
  openFind(): void;
  openReplace(): void;
  syncMeasure(): void;
  focus(): void;
}

/** Restrained monochrome Linear-inspired syntax highlighting. */
const monoLightHighlight = HighlightStyle.define([
  { tag: [t.heading1, t.heading2, t.heading3, t.heading4, t.heading5, t.heading6], color: '#1a1d23', fontWeight: '600' },
  { tag: t.strong, color: '#1a1d23', fontWeight: '600' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through', color: '#6d727a' },
  { tag: [t.link, t.url], color: '#075485' },
  { tag: [t.monospace, t.atom], color: '#20242c' },
  { tag: [t.quote, t.meta, t.processingInstruction], color: '#51555d' },
  { tag: [t.comment], color: '#6d727a', fontStyle: 'italic' },
  { tag: [t.keyword, t.operatorKeyword], color: '#1a1d23', fontWeight: '500' },
  { tag: [t.string], color: '#075485' },
  { tag: [t.number, t.bool], color: '#6e3b00' },
  { tag: [t.punctuation, t.separator], color: '#6d727a' },
]);

const monoDarkHighlight = HighlightStyle.define([
  { tag: [t.heading1, t.heading2, t.heading3, t.heading4, t.heading5, t.heading6], color: '#edeef1', fontWeight: '600' },
  { tag: t.strong, color: '#edeef1', fontWeight: '600' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through', color: '#767a83' },
  { tag: [t.link, t.url], color: '#7cb8ea' },
  { tag: [t.monospace, t.atom], color: '#e6e8ec' },
  { tag: [t.quote, t.meta, t.processingInstruction], color: '#a1a5ac' },
  { tag: [t.comment], color: '#767a83', fontStyle: 'italic' },
  { tag: [t.keyword, t.operatorKeyword], color: '#edeef1', fontWeight: '500' },
  { tag: [t.string], color: '#7cb8ea' },
  { tag: [t.number, t.bool], color: '#d9a973' },
  { tag: [t.punctuation, t.separator], color: '#767a83' },
]);

const monoEditorBaseTheme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--pane-bg)',
    color: 'var(--ui-text-primary)',
    fontFamily: 'var(--ui-font-mono)',
    fontSize: '13.5px',
    lineHeight: '1.7',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '.cm-scroller': {
    fontFamily: 'var(--ui-font-mono)',
    fontSize: '13.5px',
    lineHeight: '1.7',
    overflow: 'auto',
  },
  '.cm-content': {
    padding: 'var(--ui-space-5) 0 var(--ui-space-12)',
    caretColor: 'var(--ui-text-primary)',
    minHeight: '100%',
  },
  '.cm-line': {
    padding: '0 var(--ui-space-6)',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--pane-bg)',
    color: 'var(--ui-text-muted)',
    borderRight: '1px solid var(--ui-border-subtle)',
    paddingRight: 'var(--ui-space-1)',
    fontVariantNumeric: 'tabular-nums',
  },
  '.cm-lineNumbers .cm-gutterElement': {
    minWidth: '3.2em',
    padding: '0 var(--ui-space-2) 0 var(--ui-space-3)',
    fontSize: '12px',
    lineHeight: '22.95px',
    opacity: '0.55',
    cursor: 'pointer',
  },
  '.cm-lineNumbers .cm-gutterElement:hover': {
    opacity: '1',
    color: 'var(--ui-text-primary)',
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--ui-text-primary)',
  },
  '.cm-activeLine': {
    backgroundColor: 'var(--editor-active-line)',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'transparent',
    color: 'var(--ui-text-primary)',
    opacity: '1',
  },
  '.cm-selectionMatch': {
    backgroundColor: 'var(--ui-accent-soft)',
    borderRadius: '2px',
  },
  '.cm-panel.cm-search [name="close"]': {
    position: 'static',
    top: 'auto',
    right: 'auto',
  },
});

const monoLightTheme = EditorView.theme({}, { dark: false });
const monoDarkTheme = EditorView.theme({}, { dark: true });

const chineseSearchPhrases = EditorState.phrases.of({
  Find: '查找',
  Replace: '替换',
  next: '下一个',
  previous: '上一个',
  all: '全部',
  'match case': '区分大小写',
  regexp: '正则',
  'by word': '全字匹配',
  replace: '替换',
  'replace all': '全部替换',
  close: '关闭',
  'Go to line': '跳转行号',
  go: '跳转',
});

function headingLevel(name: string): number | undefined {
  const match = /^(?:ATX|Setext)Heading(\d)$/.exec(name);
  return match ? +match[1] : undefined;
}

const headingFold = foldService.of((state, start, end) => {
  for (let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(state).resolveInner(end, -1); node; node = node.parent) {
    if (node.from < start) break;
    const level = headingLevel(node.name);
    if (level == null) continue;
    let last = node;
    for (;;) {
      const next = last.nextSibling;
      const nextLevel = next ? headingLevel(next.name) : undefined;
      if (!next || (nextLevel != null && nextLevel <= level)) break;
      last = next;
    }
    if (last.to > end) return { from: end, to: last.to };
  }
  return null;
});

const markdownSupport = new LanguageSupport(markdownLanguage, [
  headingFold,
  pasteURLAsLink,
  Prec.high(keymap.of(markdownKeymap)),
]);

function themeExtension(theme: ThemeName) {
  return theme === 'dark'
    ? [monoEditorBaseTheme, monoDarkTheme, syntaxHighlighting(monoDarkHighlight)]
    : [monoEditorBaseTheme, monoLightTheme, syntaxHighlighting(monoLightHighlight)];
}

export function createEditor(host: HTMLElement, actions: EditorActions, options: EditorOptions): Editor {
  const themeCompartment = new Compartment();
  const wrapCompartment = new Compartment();
  let isLoading = false;
  let lastWordCount = 0;

  const computeMetrics = (state: EditorState, docChanged: boolean): EditorMetrics => {
    const head = state.selection.main.head;
    const lineObj = state.doc.lineAt(head);
    if (docChanged) lastWordCount = countWords(state.doc.toString());
    return {
      line: lineObj.number,
      col: head - lineObj.from + 1,
      lines: state.doc.lines,
      chars: state.doc.length,
      words: lastWordCount,
    };
  };

  const state = EditorState.create({
    doc: '',
    extensions: [
      lineNumbers(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      drawSelection(),
      dropCursor(),
      rectangularSelection(),
      crosshairCursor(),
      bracketMatching(),
      indentOnInput(),
      codeFolding(),
      markdownSupport,
      history(),
      chineseSearchPhrases,
      search({ top: true }),
      themeCompartment.of(themeExtension(options.theme)),
      wrapCompartment.of(options.wrap ? [EditorView.lineWrapping] : []),
      keymap.of([
        ...defaultKeymap,
        ...historyKeymap,
        ...foldKeymap,
        ...searchKeymap,
        indentWithTab,
      ]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !isLoading) {
          actions.onChange();
        }
        if ((update.docChanged || update.selectionSet) && actions.onMetrics) {
          actions.onMetrics(computeMetrics(update.state, update.docChanged));
        }
      }),
    ],
  });

  const view = new EditorView({ state, parent: host });

  view.scrollDOM.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const gutters = view.dom.querySelector('.cm-gutters');
    if (!gutters) return;
    const box = gutters.getBoundingClientRect();
    if (e.clientX < box.left || e.clientX > box.right) return;
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }, false);
    if (pos === null) return;
    actions.jumpToPreview(view.state.doc.lineAt(pos).number);
  });

  const clampLine = (line: number) => Math.min(Math.max(line, 1), view.state.doc.lines);

  const layoutSearchPanel = (): void => {
    const panel = view.dom.querySelector<HTMLElement>('.cm-panel.cm-search');
    if (!panel || panel.querySelector('.cm-search-row')) return;
    const findInput = panel.querySelector<HTMLElement>('input[name="search"]');
    const nextBtn = panel.querySelector<HTMLElement>('button[name="next"]');
    const prevBtn = panel.querySelector<HTMLElement>('button[name="prev"]');
    const allBtn = panel.querySelector<HTMLElement>('button[name="select"]');
    const closeBtn = panel.querySelector<HTMLElement>('button[name="close"]');
    const replaceInput = panel.querySelector<HTMLElement>('input[name="replace"]');
    const replaceBtn = panel.querySelector<HTMLElement>('button[name="replace"]');
    const replaceAllBtn = panel.querySelector<HTMLElement>('button[name="replaceAll"]');
    const labels = [...panel.querySelectorAll<HTMLLabelElement>(':scope > label')];

    const row1 = document.createElement('div');
    row1.className = 'cm-search-row';
    for (const el of [findInput, nextBtn, prevBtn, allBtn, closeBtn]) {
      if (el) row1.appendChild(el);
    }

    const row2 = document.createElement('div');
    row2.className = 'cm-search-row';
    for (const el of [replaceInput, replaceBtn, replaceAllBtn]) {
      if (el) row2.appendChild(el);
    }
    if (labels.length > 0) {
      const flags = document.createElement('div');
      flags.className = 'cm-search-flags';
      for (const label of labels) flags.appendChild(label);
      row2.appendChild(flags);
    }

    for (const br of [...panel.querySelectorAll(':scope > br')]) br.remove();
    panel.prepend(row1, row2);
  };

  const openPanel = (focusReplace: boolean): void => {
    openSearchPanel(view);
    layoutSearchPanel();
    if (!focusReplace) return;
    window.requestAnimationFrame(() => {
      const replaceInput = view.dom.querySelector<HTMLInputElement>('input[name="replace"]');
      replaceInput?.focus();
      replaceInput?.select();
    });
  };

  return {
    getDoc: () => view.state.doc.toString(),
    getMetrics: () => computeMetrics(view.state, true),
    replaceDoc: (content) => {
      isLoading = true;
      try {
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: content } });
      } finally {
        isLoading = false;
      }
      if (actions.onMetrics) actions.onMetrics(computeMetrics(view.state, true));
    },
    applyTheme: (theme) => {
      view.dispatch({ effects: themeCompartment.reconfigure(themeExtension(theme)) });
    },
    applyWrap: (wrap) => {
      view.dispatch({ effects: wrapCompartment.reconfigure(wrap ? [EditorView.lineWrapping] : []) });
    },
    scrollToLine: (line) => {
      view.dispatch({ effects: EditorView.scrollIntoView(view.state.doc.line(clampLine(line)).from, { y: 'start' }) });
    },
    jumpAndFocusLine: (line) => {
      const target = view.state.doc.line(clampLine(line));
      view.dispatch({ selection: { anchor: target.from }, scrollIntoView: true });
      view.focus();
    },
    openFind: () => openPanel(false),
    openReplace: () => openPanel(true),
    syncMeasure: () => {
      const measurable = view as unknown as { measure?: () => void };
      if (typeof measurable.measure === 'function') measurable.measure();
      else view.requestMeasure();
    },
    focus: () => view.focus(),
  };
}
